import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { DistrictStatus } from '../src/districts/domain/districts.model';
import {
  DistrictOptionResponseDto,
  DistrictResponseDto,
  PaginatedDistrictResponseDto,
  PaginationMetaDto,
} from '../src/districts/presentation/rest/dto/district.dto';
import { DistrictFilter } from '../src/districts/query/district.filter';

describe('■■■ Districts API (e2e) ■■■', () => {
  // テストで起動する Nest のアプリを入れておく変数
  let app: INestApplication<App>;

  // ポイント：
  // createNestApplication() は main.ts を通らないので、ValidationPipe を自分で付けます。
  // 付けないと、400 のテストが通りません。
  beforeAll(async () => {
    // ①テスト用のモジュールを組み立てる(DI コンテナを作る)
    // 本物の AppModule でアプリ(テスト用モジュール)を組み立てる
    // (モックは使わない。DB は .env.test の e2e 用 DB)
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    // ②createNestApplication():
    // テスト用に組み立てたモジュールから、本物の Nest アプリ（HTTP サーバー付き）を作る
    app = moduleRef.createNestApplication();

    // ③設定を足して、起動の準備をする
    // main.ts の設定は自動では入らないので、同じものをここで付ける
    // → class validationをグローバルに適用
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();
  });

  afterAll(async () => {
    // DB 接続などを閉じる(閉じないと jest が終わらない)
    await app.close();
  });

  //---------------------------------------------
  // GET /districts TEST(findAllPaginated)
  //---------------------------------------------
  describe('GET /districts', () => {
    it('正常系： ページネーション化された地区情報一覧がsortOrdr順(asc)で返却されること', async () => {
      // test対象API呼び出し
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        .get('/districts')
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as PaginatedDistrictResponseDto;
      // 1. ルートが配列で、期待する件数（7地区）であること
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.data).toHaveLength(7);

      // 2. body 検証
      // toMatchObject: 期待値に書いた項目だけを比べる(書いていない項目は無視)
      // 配列は件数・並び順も一致する必要がある(7件・sortOrder 順の検証にもなる)
      expect(res.body as PaginatedDistrictResponseDto).toMatchObject(
        createExpectedPaginatedDistrictResponseDto(),
      );
    });

    // ?name=渋で部分一致の確認(渋谷)
    it('正常系： クエリーパラメーターの通り、ページネーション化された地区一覧(name の部分一致)が返却されること', async () => {
      // パラメーター
      const filter = { name: '渋' } satisfies DistrictFilter;

      // test対象API呼び出し
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        .get('/districts')
        // クエリパラメータ(GET /districts?page=2&size=3になる)
        // 🗒パスに直接書いても同じ意味（.get('/districts?page=2&size=3')）
        .query(filter)
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as PaginatedDistrictResponseDto;
      // 検証：ルートが配列で、期待する件数（1件: 渋谷）であること
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.data).toHaveLength(1);

      // 期待値作成: body
      const expecetedDto = createExpectedDistrictResponseDto().filter((dto) =>
        // 部分一致: 1行で記述することで{}内でreturnを省略している
        dto.name.includes(filter.name),
      );

      // 検証: body
      expect(res.body as PaginatedDistrictResponseDto).toMatchObject(
        createExpectedPaginatedDistrictResponseDto(expecetedDto, {
          totalCount: 1,
          page: 1,
          size: 20,
        }),
      );
    });

    // メモ：実施はここまでしなくてもいいかな。
    // ?size=0・?page=0・?size=abc で 400(it.each)	ValidationPipe(UT では動かない)
    // $testCase: it.each にオブジェクトの行を渡すと、テスト名の $xxx に行の値が入る
    it.each([
      { testCase: 'size が最小値(1)未満', query: { size: 0 }, field: 'size' },
      { testCase: 'page が最小値(1)未満', query: { page: 0 }, field: 'page' },
      { testCase: 'size が数値でない', query: { size: 'abc' }, field: 'size' },
    ])(
      '異常系： $testCase の場合、400(Bad Request)が返却されること',
      async ({ query, field }) => {
        // test対象API呼び出し
        // ValidationPipe が FindAllDistrictsQueryDto のチェックで弾くので、Controller は呼ばれない
        const res = await request(app.getHttpServer())
          .get('/districts')
          .query(query)
          .expect(400);

        // 検証: ValidationPipe のエラー形式({ statusCode, message: string[], error })で、
        // 違反した項目名がメッセージに含まれること(どの項目で弾かれたかの確認)
        const body = res.body as { statusCode: number; message: string[] };
        expect(body.statusCode).toBe(400);
        expect(body.message).toEqual(
          expect.arrayContaining([expect.stringContaining(field)]),
        );
      },
    );
  });

  //---------------------------------------------
  // GET /districts/options TEST
  //---------------------------------------------
  describe('GET /districts/options', () => {
    it('正常系： 公開中の地区の選択肢(id・code・name のみ)が sortOrder 順で返却されること', async () => {
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        .get('/districts/options')
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as DistrictOptionResponseDto[];

      // 1. ルートが配列で、期待する件数（7地区）であること
      expect(Array.isArray(body)).toBe(true);
      expect(body).toHaveLength(7);

      // 2. body 検証 ⭐️現状、東京以外はdistricts無し
      // toEqual: 余計な項目(slug・statusLabel など)があると失敗する。id・code・name だけが返ることを確かめるため
      // (toMatchObject は期待値に無い項目を無視するので、余計な項目が混ざっても通ってしまう)
      expect(res.body as DistrictOptionResponseDto[]).toEqual(
        createExpectedDistrictOptionDto(),
      );
    });
  });

  //---------------------------------------------
  // GET /districts/code/:code TEST(findByCode)
  // 正常系/404
  //---------------------------------------------
  describe('GET /districts/code/:code', () => {
    // 00002 で恵比寿(statusLabel・cityName 付き)
    it('正常系： code に紐づく地区の詳細が返却されること', async () => {
      // パラメーター（恵比寿)
      const code = '00002';

      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath(GET /districts/code/:code の :code に '001' を入れる)
        // .get('/cities/code/001')
        .get(`/districts/code/${code}`)
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as DistrictResponseDto;

      // 検証: body
      // toMatchObject: 期待値に書いた項目だけを比べる(書いていない項目は無視)
      expect(body).toMatchObject(
        createExpectedDistrictResponseDto().find((dto) => dto.code === code)!,
      );
    });

    // code/999 で 404	例外 → HTTP 404
    it('異常系： 不正パラメーターのため、該当する地区が存在しないエラー(404)が発生すること', async () => {
      // パラメーター
      const code = '99999';

      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        // .get('/districts/code/999')
        .get(`/districts/code/${code}`)
        // ③ ステータス検証
        .expect(404);

      // 検証: NotFoundException のエラー形式({ statusCode, message: string, error })で、
      // メッセージに指定した code が含まれること
      const body = res.body as { statusCode: number; message: string };
      expect(body.statusCode).toBe(404);
      expect(body.message).toEqual(
        `codeに関連する地区情報が存在しません!! code: ${code}`,
      );
    });
  });

  //---------------------------------------------
  // GET /districts/:id TEST(findOne)
  // 正常系/404/400
  //---------------------------------------------
  describe('GET /districts/:id', () => {
    // 広尾の id(seed 実行時に DB で採番されるため、固定値では書けない)
    const hirooCode = '00003';
    let hirooId: string;
    const NOT_EXIST_ID = '8c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';

    // 前準備: code(seed で固定の '00003')から、広尾の id を取得しておく
    beforeAll(async () => {
      const res = await request(app.getHttpServer())
        .get(`/districts/code/${hirooCode}`)
        .expect(200);
      hirooId = (res.body as DistrictResponseDto).id;
    });

    // 00003 広尾
    it('正常系： id に紐づく地区の詳細が返却されること', async () => {
      // test対象API呼び出し
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath(GET /districts/:id)
        .get(`/districts/${hirooId}`)
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as DistrictResponseDto;

      // 期待値作成： body
      // ⭐️このコードいいね： dto[]からdtoを取得して、...dtoで{}にdtoを展開して、idを上書き
      // 期待値作成： body(広尾の期待値を取り出し、id だけ API で取得した値に差し替える)
      const expectedDistrictDto = {
        ...createExpectedDistrictResponseDto().find(
          (districtDto) => districtDto.code === hirooCode,
        )!,
        id: hirooId,
      };

      // 検証: body
      // toMatchObject: 期待値に書いた項目だけを比べる(書いていない項目は無視)
      expect(body).toMatchObject(expectedDistrictDto);
    });

    it('異常系： 存在しない id(UUID 形式)の場合、404(Not Found)が返却されること', async () => {
      await request(app.getHttpServer())
        .get(`/districts/${NOT_EXIST_ID}`)
        .expect(404);
    });

    it('異常系： id が UUID 形式でない場合、400(Bad Request)が返却されること', async () => {
      // ParseUUIDPipe が弾くので、QueryService は呼ばれない(UT では確認できなかった部分)
      await request(app.getHttpServer()).get('/districts/abc').expect(400);
    });
  });
});

/**
 * 期待値：District Response DTO (DistrictResponseDto) [] 作成 ※findAllPaginated()用
 *
 * ※id・cityId は seed 実行時に DB で決まる UUID のため、値ではなく
 * 「文字列であること」だけを検証する
 *
 * @returns District Response DTO []
 */
const createExpectedDistrictResponseDto = (): DistrictResponseDto[] =>
  [
    {
      // id・cityId は seed 実行時に DB で決まる UUID のため、値ではなく「文字列であること」だけを検証する
      id: expect.any(String) as string,
      code: '00001',
      name: '銀座',
      kanaName: 'ギンザ',
      slug: 'ginza',
      status: DistrictStatus.PUBLISHED,
      statusLabel: '反映中',
      sortOrder: 1,
      cityId: expect.any(String) as string,
      cityName: '東京',
    } satisfies DistrictResponseDto,
    {
      id: expect.any(String) as string,
      code: '00002',
      name: '恵比寿',
      kanaName: 'エビス',
      slug: 'ebisu',
      status: DistrictStatus.PUBLISHED,
      statusLabel: '反映中',
      sortOrder: 2,
      cityId: expect.any(String) as string,
      cityName: '東京',
    } satisfies DistrictResponseDto,
    {
      id: expect.any(String) as string,
      code: '00003',
      name: '広尾',
      kanaName: 'ヒロオ',
      slug: 'hiroo',
      status: DistrictStatus.PUBLISHED,
      statusLabel: '反映中',
      sortOrder: 3,
      cityId: expect.any(String) as string,
      cityName: '東京',
    } satisfies DistrictResponseDto,
    {
      id: expect.any(String) as string,
      code: '00004',
      name: '代官山',
      kanaName: 'ダイカンヤマ',
      slug: 'daikanyama',
      status: DistrictStatus.PUBLISHED,
      statusLabel: '反映中',
      sortOrder: 4,
      cityId: expect.any(String) as string,
      cityName: '東京',
    } satisfies DistrictResponseDto,
    {
      id: expect.any(String) as string,
      code: '00005',
      name: '六本木',
      kanaName: 'ロッポンギ',
      slug: 'roppongi',
      status: DistrictStatus.PUBLISHED,
      statusLabel: '反映中',
      sortOrder: 5,
      cityId: expect.any(String) as string,
      cityName: '東京',
    } satisfies DistrictResponseDto,
    {
      id: expect.any(String) as string,
      code: '00006',
      name: '神楽坂',
      kanaName: 'カグラザカ',
      slug: 'kagurazaka',
      status: DistrictStatus.PUBLISHED,
      statusLabel: '反映中',
      sortOrder: 6,
      cityId: expect.any(String) as string,
      cityName: '東京',
    } satisfies DistrictResponseDto,
    {
      id: expect.any(String) as string,
      code: '00007',
      name: '渋谷',
      kanaName: 'シブヤ',
      slug: 'shibuya',
      status: DistrictStatus.PUBLISHED,
      statusLabel: '反映中',
      sortOrder: 7,
      cityId: expect.any(String) as string,
      cityName: '東京',
    } satisfies DistrictResponseDto,
  ] satisfies DistrictResponseDto[];

/**
 * 期待値：Paginated District Response DTO (PaginatedDistrictResponseDto) [] 作成 ※findAllPaginated()用
 *
 * ※id・cityId は seed 実行時に DB で決まる UUID のため、値ではなく
 * 「文字列であること」だけを検証する
 *
 * @param overrides 項目の上書きパラメーター
 * @returns Paginated District Response DTO []
 */
const createExpectedPaginatedDistrictResponseDto = (
  dto?: DistrictResponseDto[],
  overrides: Partial<{ totalCount: number; page: number; size: number }> = {},
): PaginatedDistrictResponseDto => {
  if (!dto) {
    dto = createExpectedDistrictResponseDto();
  }

  return {
    data: dto,
    meta: {
      totalCount: 7,
      page: 1,
      size: 20,
      ...overrides,
    } satisfies PaginationMetaDto,
  } satisfies PaginatedDistrictResponseDto;
};

/**
 * 期待値：District Option Response DTO (DistrictOptionResponseDto) [] 作成 ※findAll()用
 *
 * ※id は seed 実行時に DB で決まる UUID のため、値ではなく
 * 「文字列であること」だけを検証する
 *
 * @returns District Option Response DTO []
 */
const createExpectedDistrictOptionDto = (): DistrictOptionResponseDto[] =>
  [
    {
      // id・cityId は seed 実行時に DB で決まる UUID のため、値ではなく「文字列であること」だけを検証する
      id: expect.any(String) as string,
      code: '00001',
      name: '銀座',
    } satisfies DistrictOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '00002',
      name: '恵比寿',
    } satisfies DistrictOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '00003',
      name: '広尾',
    } satisfies DistrictOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '00004',
      name: '代官山',
    } satisfies DistrictOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '00005',
      name: '六本木',
    } satisfies DistrictOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '00006',
      name: '神楽坂',
    } satisfies DistrictOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '00007',
      name: '渋谷',
    } satisfies DistrictOptionResponseDto,
  ] satisfies DistrictOptionResponseDto[];
