import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import {
  CityResponseDto,
  CreateCityDto,
} from '../src/cities/presentation/rest/dto/city.dto';
import { UpdateCityDto } from '../src/cities/presentation/rest/dto/update-city.dto';
import { PrismaService } from '../src/prisma/prisma.service';

describe('■■■ Cities Command API (e2e) ■■■', () => {
  // テストで起動する Nest のアプリを入れておく変数
  let app: INestApplication<App>;
  // テストデータの後片づけ(物理削除)に使う
  let prisma: PrismaService;
  // 更新系の API に付ける JWT(beforeAll で /auth/signin から取得する)
  let token: string;
  // 作成した都市の id(作成のテストで入れて、以降のテストで使う)
  let cityId: string;

  beforeAll(async () => {
    // ①テスト用のモジュールを組み立てる(本物の AppModule。DB は .env.test の e2e 用 DB)
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    // ②テスト用のモジュールから、本物の Nest アプリ(HTTP サーバー付き)を作る
    app = moduleRef.createNestApplication();

    // ③main.ts の設定は自動では入らないので、同じものをここで付ける
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();

    // ④後片づけ用に、DI コンテナから PrismaService を取り出す
    prisma = app.get(PrismaService);

    // ⑤前回の実行が途中で落ちて、テストデータが残っている場合に備えて消しておく
    // (残っていると、作成で code の重複 409 になり、何回実行しても同じ結果にならない)
    await deleteTestCity(prisma);

    // ⑥seed ユーザーでログインして、JWT を取得しておく
    // memo: POST は @HttpCode を付けていないので 201 が返る
    const res = await request(app.getHttpServer())
      .post('/auth/signin')
      .send(SEED_USER)
      .expect(201);
    token = (res.body as { token: string }).token;
  });

  afterAll(async () => {
    // テストで作った都市を物理削除する
    // DELETE /cities/:id は論理削除(status を suspended にする)なので、行は DB に残るため
    await deleteTestCity(prisma);

    // DB 接続などを閉じる(閉じないと jest が終わらない)
    await app.close();
  });

  //---------------------------------------------
  // POST /cities TEST(create)
  //---------------------------------------------
  // 作成(POST /cities)のテストの参照系との違い(3点)
  // - .set() でトークンを付けること
  // - .send() で body を送ること、
  // - 返ってきた id を後のテストで使うために
  // 変数に取っておくことです。
  describe('POST /cities', () => {
    it('正常系： 都市が作成され、status が editing(編集中)で返却されること', async () => {
      // リクエストの body
      const reqDto = createTestCityDto();

      // test対象API呼び出し
      const res = await request(app.getHttpServer())
        // ① メソッドとPath(POST /cities)
        .post('/cities')
        // ② JWT をヘッダーに付ける(付けないと AuthGuard で 401)
        .set('Authorization', `Bearer ${token}`)
        // ③ body(JSON)を送る
        .send(reqDto)
        // ④ ステータス検証(POST は @HttpCode を付けていないので 201)
        .expect(201);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as CityResponseDto;

      // 検証: body
      // 作成時は status が editing 固定。id・prefectureId は DB で決まる UUID なので型だけ見る
      expect(body).toMatchObject({
        id: expect.any(String) as string,
        code: TEST_CITY_CODE,
        name: 'e2eテスト市',
        kanaName: 'イーツーイーテストシ',
        slug: TEST_CITY_SLUG,
        status: 'editing',
        statusLabel: '編集中',
        sortOrder: 99,
        prefectureId: expect.any(String) as string,
        // repositoryはdomain以外の項目は返却しない。
        // prefectureName: '神奈川県',
      } satisfies CityResponseDto);

      // 後のテスト(更新・publish・unpublish・delete)で使うため、作成された id を取っておく
      cityId = body.id;
    });

    // 認証: AuthGuard('jwt') が弾くので、Controller は呼ばれない(UT では確認できない部分)
    it('異常系： トークンなしの場合、401(Unauthorized)が返却されること', async () => {
      await request(app.getHttpServer())
        .post('/cities')
        // .set('Authorization', ...) を付けない
        .send(createTestCityDto())
        .expect(401);
    });

    /**
     * 確認観点２つ
     * ・controller で 「@Body() dto: CreateCityDto」 と型を付けていること
     * (付け忘れたり anyにしたりすると、チェックされずに素通りします)
     *
     * ・アプリ全体に ValidationPipe が付いていること
     *
     * 入力チェック: body が ValidationPipe を通ること(@Body() の型付けと、グローバルの
     * ValidationPipe の確認)
     * 項目ごとのチェック内容は dto の UT で確認済みなので、代表で slug の形式違反を1件だけ見る
     */
    it('異常系： body の入力チェックに違反した場合(slug の形式が不正)、400(Bad Request)が返却されること', async () => {
      const res = await request(app.getHttpServer())
        .post('/cities')
        .set('Authorization', `Bearer ${token}`)
        .send(createTestCityDto({ slug: 'E2E_Test' }))
        .expect(400);

      // 検証: ValidationPipe のエラー形式で、slug の違反メッセージが含まれること
      const body = res.body as { statusCode: number; message: string[] };
      expect(body.statusCode).toBe(400);
      expect(body.message).toEqual(
        expect.arrayContaining([expect.stringContaining('slug')]),
      );
    });

    // 一意制約: 本物の DB の一意制約違反(P2002)が 409 に変換されること(UT はモックなので確認できない部分)
    it('異常系： slug が既存の都市と重複する場合、409(Conflict)が返却されること', async () => {
      // code はテストデータ用、slug だけ seed の東京(tokyo)と重ねる
      const res = await request(app.getHttpServer())
        .post('/cities')
        .set('Authorization', `Bearer ${token}`)
        .send(createTestCityDto({ code: '902', slug: 'tokyo' }))
        .expect(409);

      const body = res.body as { statusCode: number; message: string };
      expect(body.statusCode).toBe(409);
      expect(body.message).toContain('slug');
    });
  });

  //---------------------------------------------
  // POST /cities:id TEST(update)
  //---------------------------------------------
  describe('POST /cities:id', () => {
    it('正常系： 都市が作成され、status が editing(編集中)で返却されること', async () => {
      // リクエストの body
      const reqDto = createTestUpdateCityDto();

      // test対象API呼び出し
      const res = await request(app.getHttpServer())
        // ① メソッドとPath(POST /cities)
        .patch(`/cities/${cityId}`)
        // ② JWT をヘッダーに付ける(付けないと AuthGuard で 401)
        .set('Authorization', `Bearer ${token}`)
        // ③ body(JSON)を送る
        .send(reqDto)
        // ④ ステータス検証(POST は @HttpCode を付けていないので 201)
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as CityResponseDto;

      // 検証: body
      // 作成時は status が editing 固定。id・prefectureId は DB で決まる UUID なので型だけ見る
      expect(body).toMatchObject({
        id: expect.any(String) as string,
        code: TEST_CITY_CODE,
        name: 'e2eテスト市(更新)',
        kanaName: 'イーツーイーテストシコウシン',
        slug: TEST_CITY_SLUG,
        status: 'editing',
        statusLabel: '編集中',
        sortOrder: 100,
        prefectureId: expect.any(String) as string,
        // repositoryはdomain以外の項目は返却しない。
        // prefectureName: '神奈川県',
      } satisfies CityResponseDto);

      // 後のテスト(更新・publish・unpublish・delete)で使うため、作成された id を取っておく
      cityId = body.id;
    });

    // // 認証: AuthGuard('jwt') が弾くので、Controller は呼ばれない(UT では確認できない部分)
    // it('異常系： トークンなしの場合、401(Unauthorized)が返却されること', async () => {
    //   await request(app.getHttpServer())
    //     .patch('/cities')
    //     // .set('Authorization', ...) を付けない
    //     .send(createTestCityDto())
    //     .expect(401);
    // });

    // /**
    //  * 確認観点２つ
    //  * ・controller で 「@Body() dto: CreateCityDto」 と型を付けていること
    //  * (付け忘れたり anyにしたりすると、チェックされずに素通りします)
    //  *
    //  * ・アプリ全体に ValidationPipe が付いていること
    //  *
    //  * 入力チェック: body が ValidationPipe を通ること(@Body() の型付けと、グローバルの
    //  * ValidationPipe の確認)
    //  * 項目ごとのチェック内容は dto の UT で確認済みなので、代表で slug の形式違反を1件だけ見る
    //  */
    // it('異常系： body の入力チェックに違反した場合(slug の形式が不正)、400(Bad Request)が返却されること', async () => {
    //   const res = await request(app.getHttpServer())
    //     .patch('/cities')
    //     .set('Authorization', `Bearer ${token}`)
    //     .send(createTestCityDto({ slug: 'E2E_Test' }))
    //     .expect(400);

    //   // 検証: ValidationPipe のエラー形式で、slug の違反メッセージが含まれること
    //   const body = res.body as { statusCode: number; message: string[] };
    //   expect(body.statusCode).toBe(400);
    //   expect(body.message).toEqual(
    //     expect.arrayContaining([expect.stringContaining('slug')]),
    //   );
    // });

    // // 一意制約: 本物の DB の一意制約違反(P2002)が 409 に変換されること(UT はモックなので確認できない部分)
    // it('異常系： slug が既存の都市と重複する場合、409(Conflict)が返却されること', async () => {
    //   // code はテストデータ用、slug だけ seed の東京(tokyo)と重ねる
    //   const res = await request(app.getHttpServer())
    //     .patch('/cities')
    //     .set('Authorization', `Bearer ${token}`)
    //     .send(createTestCityDto({ code: '902', slug: 'tokyo' }))
    //     .expect(409);

    //   const body = res.body as { statusCode: number; message: string };
    //   expect(body.statusCode).toBe(409);
    //   expect(body.message).toContain('slug');
    // });
  });
});

/**
 * テストデータ: seed と重ならない code・slug にする
 */
const TEST_CITY_CODE = '901';
const TEST_CITY_SLUG = 'e2e-test-city';

/**
 * seed ユーザー(prisma/seed.ts と同じ値)
 */
const SEED_USER = {
  email: 'seed@example.com',
  password: process.env.SEED_USER_PASSWORD ?? 'Passw0rd!',
};

/**
 * テストで作った都市を物理削除する(code・slug のどちらかが一致する行)
 *
 * @param prisma PrismaService
 */
const deleteTestCity = async (prisma: PrismaService): Promise<void> => {
  await prisma.city.deleteMany({
    where: { OR: [{ code: TEST_CITY_CODE }, { slug: TEST_CITY_SLUG }] },
  });
};

/**
 * リクエスト: 都市作成 DTO(CreateCityDto)作成
 *
 * @param overrides 項目の上書き(slug の重複テストなどで使う)
 * @returns CreateCityDto
 */
const createTestCityDto = (
  overrides: Partial<CreateCityDto> = {},
): CreateCityDto =>
  ({
    code: TEST_CITY_CODE,
    name: 'e2eテスト市',
    kanaName: 'イーツーイーテストシ',
    slug: TEST_CITY_SLUG,
    sortOrder: 99,
    prefectureCode: '14', // 神奈川県
    ...overrides,
  }) satisfies CreateCityDto;

/**
 * リクエスト: UpdateCityDto作成
 *
 * @param overrides 項目の上書き(slug の重複テストなどで使う)
 * @returns UpdateCityDto
 */
const createTestUpdateCityDto = (
  overrides: Partial<UpdateCityDto> = {},
): UpdateCityDto =>
  ({
    // ⭐️code と slug を入れない: 更新で変えてしまうと、afterAll の物理削除で行が見つからず
    // DB に残ります。
    // code: TEST_CITY_CODE,
    // slug: TEST_CITY_SLUG,
    name: 'e2eテスト市(更新)',
    kanaName: 'イーツーイーテストシコウシン',
    sortOrder: 100,
    prefectureCode: '13', // 東京都(作成時の神奈川県から変える)
    ...overrides,
  }) satisfies UpdateCityDto;
