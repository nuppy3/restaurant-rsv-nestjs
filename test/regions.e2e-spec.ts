import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import {
  PaginatedRegionResponseDto,
  PaginationMetaDto,
  RegionOptionResponseDto,
  RegionResponseDto,
} from '../src/regions/presentation/rest/dto/region.dto';
import { RegionFilter } from '../src/regions/query/region.filter';

describe('■■■ Regions API (e2e) ■■■', () => {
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
  // GET /regions TEST(findAllPaginated)
  //---------------------------------------------
  describe('GET /regions', () => {
    it('正常系： ページネーション化されたエリア情報一覧がsortOrdr順(code:asc)で返却されること', async () => {
      // test対象API呼び出し
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        .get('/regions')
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as PaginatedRegionResponseDto;
      // 1. ルートが配列で、期待する件数（7エリア）であること
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.data).toHaveLength(8);

      // 2. body 検証
      // toMatchObject: 期待値に書いた項目だけを比べる(書いていない項目は無視)
      // 配列は件数・並び順も一致する必要がある(8件・sortOrder 順の検証にもなる)
      expect(res.body as PaginatedRegionResponseDto).toMatchObject(
        createExpectedPaginatedRegionResponseDto(),
      );
    });

    // ?name=渋で部分一致の確認(渋谷)
    it('正常系： クエリーパラメーターの通り、ページネーション化されたエリア一覧(name の部分一致)が返却されること', async () => {
      // パラメーター
      const filter = { name: '中' } satisfies RegionFilter;

      // test対象API呼び出し
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        .get('/regions')
        // クエリパラメータ(GET /regions?page=2&size=3になる)
        // 🗒パスに直接書いても同じ意味（.get('/regions?page=2&size=3')）
        .query(filter)
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as PaginatedRegionResponseDto;
      // 検証：ルートが配列で、期待する件数（2件: 中部/中国）であること
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.data).toHaveLength(2);

      // 期待値作成: body
      const expecetedDto = createExpectedRegionResponseDtos().filter((dto) =>
        // 部分一致: 1行で記述することで{}内でreturnを省略している
        dto.name.includes(filter.name),
      );

      // 検証: body
      expect(res.body as PaginatedRegionResponseDto).toMatchObject(
        createExpectedPaginatedRegionResponseDto(expecetedDto, {
          totalCount: 2,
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
        // ValidationPipe が FindAllRegionsQueryDto のチェックで弾くので、Controller は呼ばれない
        const res = await request(app.getHttpServer())
          .get('/regions')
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
  // GET /regions/options TEST
  //---------------------------------------------
  describe('GET /regions/options', () => {
    it('正常系： 公開中のエリアの選択肢(id・code・name のみ)が sortOrder 順で返却されること', async () => {
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        .get('/regions/options')
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as RegionOptionResponseDto[];

      // 1. ルートが配列で、期待する件数（8エリア）であること
      expect(Array.isArray(body)).toBe(true);
      expect(body).toHaveLength(8);

      // 2. body 検証
      // toEqual: 余計な項目(slug・statusLabel など)があると失敗する。id・code・name だけが返ることを確かめるため
      // (toMatchObject は期待値に無い項目を無視するので、余計な項目が混ざっても通ってしまう)
      expect(res.body as RegionOptionResponseDto[]).toEqual(
        createExpectedRegionOptionDto(),
      );
    });
  });

  //---------------------------------------------
  // GET /regions/code/:code TEST(findByCode)
  // 正常系/404
  //---------------------------------------------
  describe('GET /regions/code/:code', () => {
    // 00002 で恵比寿(statusLabel・cityName 付き)
    it('正常系： code に紐づくエリアの詳細が返却されること', async () => {
      // パラメーター（恵比寿)
      const code = '01';

      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath(GET /regions/code/:code の :code に '001' を入れる)
        // .get('/regions/code/001')
        .get(`/regions/code/${code}`)
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as RegionResponseDto;

      // 検証: body
      // toMatchObject: 期待値に書いた項目だけを比べる(書いていない項目は無視)
      expect(body).toMatchObject(
        createExpectedRegionResponseDtos().find((dto) => dto.code === code)!,
      );
    });

    // code/999 で 404	例外 → HTTP 404
    it('異常系： 不正パラメーターのため、該当するエリアが存在しないエラー(404)が発生すること', async () => {
      // パラメーター
      const code = '99';

      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        // .get('/regions/code/99')
        .get(`/regions/code/${code}`)
        // ③ ステータス検証
        .expect(404);

      // 検証: NotFoundException のエラー形式({ statusCode, message: string, error })で、
      // メッセージに指定した code が含まれること
      const body = res.body as { statusCode: number; message: string };
      expect(body.statusCode).toBe(404);
      expect(body.message).toEqual(
        `codeに関連するエリア情報が存在しません!! regionCode: ${code}`,
      );
    });
  });

  //---------------------------------------------
  // GET /regions/:id TEST(findOne)
  // 正常系/404/400
  //---------------------------------------------
  describe('GET /regions/:id', () => {
    // 広尾の id(seed 実行時に DB で採番されるため、固定値では書けない)
    const kantoCode = '03';
    let kantoId: string;
    const NOT_EXIST_ID = '8c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';

    // 前準備: code(seed で固定の '00003')から、広尾の id を取得しておく
    beforeAll(async () => {
      const res = await request(app.getHttpServer())
        .get(`/regions/code/${kantoCode}`)
        .expect(200);
      kantoId = (res.body as RegionResponseDto).id;
    });

    // 00003 広尾
    it('正常系： id に紐づくエリアの詳細が返却されること', async () => {
      // test対象API呼び出し
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath(GET /regions/:id)
        .get(`/regions/${kantoId}`)
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as RegionResponseDto;

      // 期待値作成： body
      // ⭐️このコードいいね： dto[]からdtoを取得して、...dtoで{}にdtoを展開して、idを上書き
      // 期待値作成： body(広尾の期待値を取り出し、id だけ API で取得した値に差し替える)
      const expectedRegionDto = {
        ...createExpectedRegionResponseDtos().find(
          (districtDto) => districtDto.code === kantoCode,
        )!,
        id: kantoId,
      };

      // 検証: body
      // toMatchObject: 期待値に書いた項目だけを比べる(書いていない項目は無視)
      expect(body).toMatchObject(expectedRegionDto);
    });

    it('異常系： 存在しない id(UUID 形式)の場合、404(Not Found)が返却されること', async () => {
      await request(app.getHttpServer())
        .get(`/regions/${NOT_EXIST_ID}`)
        .expect(404);
    });

    it('異常系： id が UUID 形式でない場合、400(Bad Request)が返却されること', async () => {
      // ParseUUIDPipe が弾くので、QueryService は呼ばれない(UT では確認できなかった部分)
      await request(app.getHttpServer()).get('/regions/abc').expect(400);
    });
  });
});

/**
 * 期待値：Region Response DTO (RegionResponseDto) [] 作成 ※findAllPaginated()用
 *
 * ※id・cityId は seed 実行時に DB で決まる UUID のため、値ではなく
 * 「文字列であること」だけを検証する
 *
 * @returns Region Response DTO []
 */
const createExpectedRegionResponseDtos = (): RegionResponseDto[] =>
  [
    {
      // id・cityId は seed 実行時に DB で決まる UUID のため、値ではなく「文字列であること」だけを検証する
      id: expect.any(String) as string,
      name: '北海道',
      code: '01',
      kanaName: 'ホッカイドウ',
      status: 'published',
      kanaEn: 'hokkaido',
      statusLabel: '掲載中',
      prefectureCount: 1,
    } satisfies RegionResponseDto,
    {
      id: expect.any(String) as string,
      name: '東北',
      code: '02',
      kanaName: 'トウホク',
      status: 'published',
      kanaEn: 'tohoku',
      statusLabel: '掲載中',
      prefectureCount: 6,
    } satisfies RegionResponseDto,
    {
      id: expect.any(String) as string,
      name: '関東',
      code: '03',
      kanaName: 'カントウ',
      status: 'published',
      kanaEn: 'kanto',
      statusLabel: '掲載中',
      prefectureCount: 7,
    } satisfies RegionResponseDto,
    {
      id: expect.any(String) as string,
      name: '中部',
      code: '04',
      kanaName: 'チュウブ',
      status: 'published',
      kanaEn: 'chubu',
      statusLabel: '掲載中',
      prefectureCount: 9,
    } satisfies RegionResponseDto,
    {
      id: expect.any(String) as string,
      name: '近畿',
      code: '05',
      kanaName: 'キンキ',
      status: 'published',
      kanaEn: 'kinki',
      statusLabel: '掲載中',
      prefectureCount: 7,
    } satisfies RegionResponseDto,
    {
      id: expect.any(String) as string,
      name: '中国',
      code: '06',
      kanaName: 'チュウゴク',
      status: 'published',
      kanaEn: 'chugoku',
      statusLabel: '掲載中',
      prefectureCount: 5,
    } satisfies RegionResponseDto,
    {
      id: expect.any(String) as string,
      name: '四国',
      code: '07',
      kanaName: 'シコク',
      status: 'published',
      kanaEn: 'shikoku',
      statusLabel: '掲載中',
      prefectureCount: 4,
    } satisfies RegionResponseDto,
    {
      id: expect.any(String) as string,
      name: '九州',
      code: '08',
      kanaName: 'キュウシュウ',
      status: 'published',
      kanaEn: 'kyushu',
      statusLabel: '掲載中',
      prefectureCount: 8,
    } satisfies RegionResponseDto,
  ] satisfies RegionResponseDto[];

/**
 * 期待値：Paginated Region Response DTO (PaginatedRegionResponseDto) [] 作成 ※findAllPaginated()用
 *
 * ※id・cityId は seed 実行時に DB で決まる UUID のため、値ではなく
 * 「文字列であること」だけを検証する
 *
 * @param overrides 項目の上書きパラメーター
 * @returns Paginated Region Response DTO []
 */
const createExpectedPaginatedRegionResponseDto = (
  dto?: RegionResponseDto[],
  overrides: Partial<{ totalCount: number; page: number; size: number }> = {},
): PaginatedRegionResponseDto => {
  if (!dto) {
    dto = createExpectedRegionResponseDtos();
  }

  return {
    data: dto,
    meta: {
      totalCount: 8,
      page: 1,
      size: 20,
      ...overrides,
    } satisfies PaginationMetaDto,
  } satisfies PaginatedRegionResponseDto;
};

/**
 * 期待値：Region Option Response DTO (RegionOptionResponseDto) [] 作成 ※findAll()用
 *
 * ※id は seed 実行時に DB で決まる UUID のため、値ではなく
 * 「文字列であること」だけを検証する
 *
 * @returns Region Option Response DTO []
 */
const createExpectedRegionOptionDto = (): RegionOptionResponseDto[] =>
  [
    {
      // id・cityId は seed 実行時に DB で決まる UUID のため、値ではなく「文字列であること」だけを検証する
      id: expect.any(String) as string,
      code: '01',
      name: '北海道',
    } satisfies RegionOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '02',
      name: '東北',
    } satisfies RegionOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '03',
      name: '関東',
    } satisfies RegionOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '04',
      name: '中部',
    } satisfies RegionOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '05',
      name: '近畿',
    } satisfies RegionOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '06',
      name: '中国',
    } satisfies RegionOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '07',
      name: '四国',
    } satisfies RegionOptionResponseDto,
    {
      id: expect.any(String) as string,
      code: '08',
      name: '九州',
    } satisfies RegionOptionResponseDto,
  ] satisfies RegionOptionResponseDto[];
