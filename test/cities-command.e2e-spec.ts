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
  // PATCH /cities/:id TEST(update)
  //---------------------------------------------
  // memo: ここでの都市は POST(作成)の後の editing の状態
  describe('PATCH /cities/:id', () => {
    it('正常系： 都市が更新され、更新後の内容で返却されること', async () => {
      // リクエストの body
      const reqDto = createTestUpdateCityDto();

      // test対象API呼び出し
      const res = await request(app.getHttpServer())
        // ① メソッドとPath(PATCH /cities/:id。id は作成のテストで取っておいたもの)
        .patch(`/cities/${cityId}`)
        // ② JWT をヘッダーに付ける(付けないと AuthGuard で 401)
        .set('Authorization', `Bearer ${token}`)
        // ③ body(JSON)を送る
        .send(reqDto)
        // ④ ステータス検証(PATCH は 200)
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as CityResponseDto;

      // 検証: body
      // 更新しても status は editing のまま。code・slug は送っていないので変わらない
      // prefectureId は DB で決まる UUID なので型だけ見る
      expect(body).toMatchObject({
        id: cityId,
        code: TEST_CITY_CODE,
        name: 'e2eテスト市(更新)',
        kanaName: 'イーツーイーテストシコウシン',
        slug: TEST_CITY_SLUG,
        status: 'editing',
        statusLabel: '編集中',
        sortOrder: 100,
        prefectureId: expect.any(String) as string,
        // repositoryはdomain以外の項目は返却しない。
        // prefectureName: '東京都',
      } satisfies CityResponseDto);
    });

    // 認証: AuthGuard('jwt') が弾くので、Controller は呼ばれない(UT では確認できない部分)
    it('異常系： トークンなしの場合、401(Unauthorized)が返却されること', async () => {
      await request(app.getHttpServer())
        .patch(`/cities/${cityId}`)
        // .set('Authorization', ...) を付けない
        .send(createTestUpdateCityDto())
        .expect(401);
    });

    /**
     * 確認観点２つ
     * ・controller で 「@Body() dto: UpdateCityDto」 と型を付けていること
     * (付け忘れたり anyにしたりすると、チェックされずに素通りします)
     *
     * ・アプリ全体に ValidationPipe が付いていること
     *
     * 項目ごとのチェック内容は dto の UT で確認済みなので、代表で slug の形式違反を1件だけ見る
     */
    it('異常系： body の入力チェックに違反した場合(slug の形式が不正)、400(Bad Request)が返却されること', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/cities/${cityId}`)
        .set('Authorization', `Bearer ${token}`)
        .send(createTestUpdateCityDto({ slug: 'E2E_Test' }))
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
      const res = await request(app.getHttpServer())
        .patch(`/cities/${cityId}`)
        .set('Authorization', `Bearer ${token}`)
        // slug だけ seed の東京(tokyo)と重ねる
        .send(createTestUpdateCityDto({ slug: 'tokyo' }))
        .expect(409);

      const body = res.body as { statusCode: number; message: string };
      expect(body.statusCode).toBe(409);
      expect(body.message).toContain('slug');
    });
  });

  //---------------------------------------------
  // POST /cities/:id/publish TEST(publish)
  //---------------------------------------------
  // memo: describe・it は書いた順に実行されるので、ここでの都市は PATCH の後の editing の状態
  describe('POST /cities/:id/publish', () => {
    it('正常系： 都市が公開され、status が published(反映中)で返却されること', async () => {
      // test対象API呼び出し(body なし)
      const res = await request(app.getHttpServer())
        .post(`/cities/${cityId}/publish`)
        .set('Authorization', `Bearer ${token}`)
        // POST は @HttpCode を付けていないので 201
        .expect(201);

      // 検証: status だけが変わり、ほかの項目は PATCH の後のまま
      expect(res.body as CityResponseDto).toMatchObject({
        id: cityId,
        code: TEST_CITY_CODE,
        name: 'e2eテスト市(更新)',
        status: 'published',
        statusLabel: '反映中',
      } satisfies Partial<CityResponseDto>);
    });

    // ドメインのルール: 公開中は更新できない(Entity の例外 → DomainException の 409)
    it('異常系： 公開中の都市を更新した場合、409(Conflict)が返却されること', async () => {
      await request(app.getHttpServer())
        .patch(`/cities/${cityId}`)
        .set('Authorization', `Bearer ${token}`)
        .send(createTestUpdateCityDto({ name: '公開中は更新できない' }))
        .expect(409);
    });

    // ドメインのルール: すでに公開中なら、もう一度公開できない
    it('異常系： すでに公開中の都市を公開した場合、409(Conflict)が返却されること', async () => {
      await request(app.getHttpServer())
        .post(`/cities/${cityId}/publish`)
        .set('Authorization', `Bearer ${token}`)
        .expect(409);
    });
  });

  //---------------------------------------------
  // POST /cities/:id/unpublish TEST(unpublish)
  //---------------------------------------------
  // memo: ここでの都市は publish の後の published の状態
  describe('POST /cities/:id/unpublish', () => {
    it('正常系： 都市の公開が取り下げられ、status が editing(編集中)で返却されること', async () => {
      // test対象API呼び出し(body なし)
      const res = await request(app.getHttpServer())
        .post(`/cities/${cityId}/unpublish`)
        .set('Authorization', `Bearer ${token}`)
        .expect(201);

      // 検証: editing に戻ること
      expect(res.body as CityResponseDto).toMatchObject({
        id: cityId,
        code: TEST_CITY_CODE,
        status: 'editing',
        statusLabel: '編集中',
      } satisfies Partial<CityResponseDto>);
    });

    // ドメインのルール: すでに編集中なら、取り下げできない
    it('異常系： すでに編集中の都市の公開を取り下げた場合、409(Conflict)が返却されること', async () => {
      await request(app.getHttpServer())
        .post(`/cities/${cityId}/unpublish`)
        .set('Authorization', `Bearer ${token}`)
        .expect(409);
    });
  });

  //---------------------------------------------
  // DELETE /cities/:id TEST(remove)
  //---------------------------------------------
  // memo: ここでの都市は unpublish の後の editing の状態
  // DELETE は論理削除(status を suspended にする)。行は DB に残るので、afterAll で物理削除する
  describe('DELETE /cities/:id', () => {
    it('正常系： 都市が停止され、status が suspended(停止)で返却されること', async () => {
      // test対象API呼び出し
      const res = await request(app.getHttpServer())
        .delete(`/cities/${cityId}`)
        .set('Authorization', `Bearer ${token}`)
        // DELETE は 200
        .expect(200);

      // 検証: suspended になった都市が返ること(物理削除ではない)
      expect(res.body as CityResponseDto).toMatchObject({
        id: cityId,
        code: TEST_CITY_CODE,
        status: 'suspended',
        statusLabel: '停止',
      } satisfies Partial<CityResponseDto>);
    });

    // ドメインのルール: すでに停止中なら、もう一度停止できない
    it('異常系： すでに停止中の都市を削除した場合、409(Conflict)が返却されること', async () => {
      await request(app.getHttpServer())
        .delete(`/cities/${cityId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(409);
    });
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
