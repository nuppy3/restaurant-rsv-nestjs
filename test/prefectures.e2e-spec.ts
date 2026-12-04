import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import {
  PaginatedPrefectureResponseDto,
  PrefecturePaginationMetaDto,
  PrefectureResponseDto,
} from '../src/prefectures/presentation/rest/dto/prefecture.dto';
import { PrefectureFilter } from '../src/prefectures/query/prefecture.filter';

describe('■■■ Prefectures API (e2e) ■■■', () => {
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
  // GET /prefectures TEST(findAllPaginated)
  //---------------------------------------------
  describe('GET /prefectures', () => {
    it('正常系： ページネーション化された都道府県情報一覧が code 昇順で返却されること', async () => {
      // test対象API呼び出し
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        .get('/prefectures')
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as PaginatedPrefectureResponseDto;
      // 1. ルートが配列で、期待する件数（既定のページサイズ 20件）であること
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.data).toHaveLength(20);

      // 2. body 検証
      // toMatchObject: 期待値に書いた項目だけを比べる(書いていない項目は無視)
      // 配列は件数・並び順も一致する必要がある(20件・code 昇順の検証にもなる)
      expect(res.body as PaginatedPrefectureResponseDto).toMatchObject(
        createExpectedPaginatedPrefectureResponseDto(),
      );
    });

    // ?page=2&size=10 で10件(code 11〜20)	skip / take の計算
    it('正常系： クエリーパラメーターの通り、ページネーション化された都道府県一覧が返却されること', async () => {
      // パラメーター
      const filter = { page: 2, size: 10 } satisfies PrefectureFilter;

      // test対象API呼び出し
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        .get('/prefectures')
        // クエリパラメータ(GET /prefectures?page=2&size=10 になる)
        // 🗒パスに直接書いても同じ意味（.get('/prefectures?page=2&size=10')）
        .query(filter)
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as PaginatedPrefectureResponseDto;
      // 検証：ルートが配列で、期待する件数（10件: 埼玉県〜長野県）であること
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.data).toHaveLength(10);

      // 期待値作成: body
      const expecetedDto = createExpectedPrefectureResponseDtos().slice(10, 20);

      // 検証: body
      expect(res.body as PaginatedPrefectureResponseDto).toMatchObject(
        createExpectedPaginatedPrefectureResponseDto(expecetedDto, {
          // totalCount: 47,
          page: 2,
          size: 10,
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
        // ValidationPipe が FindAllPrefecturesQueryDto のチェックで弾くので、Controller は呼ばれない
        const res = await request(app.getHttpServer())
          .get('/prefectures')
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
  // GET /prefectures/code/:code TEST(findByCode)
  // 正常系/404
  //---------------------------------------------
  describe('GET /prefectures/code/:code', () => {
    // 01 で北海道(statusLabel 付き)
    it('正常系： code に紐づく都道府県の詳細が返却されること', async () => {
      // パラメーター（北海道）
      const code = '01';

      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath(GET /prefectures/code/:code の :code に '01' を入れる)
        .get(`/prefectures/code/${code}`)
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as PrefectureResponseDto;

      // 検証: body
      // toMatchObject: 期待値に書いた項目だけを比べる(書いていない項目は無視)
      expect(body).toMatchObject(
        createExpectedPrefectureResponseDtos().find(
          (dto) => dto.code === code,
        )!,
      );
    });

    // code/99 で 404	例外 → HTTP 404
    it('異常系： 不正パラメーターのため、該当する都道府県が存在しないエラー(404)が発生すること', async () => {
      // パラメーター
      const code = '99';

      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath
        // .get('/prefectures/code/99')
        .get(`/prefectures/code/${code}`)
        // ③ ステータス検証
        .expect(404);

      // 検証: NotFoundException のエラー形式({ statusCode, message: string, error })で、
      // メッセージに指定した code が含まれること
      const body = res.body as { statusCode: number; message: string };
      expect(body.statusCode).toBe(404);
      expect(body.message).toEqual(
        `codeに関連する都道府県情報が存在しません!! code: ${code}`,
      );
    });
  });

  //---------------------------------------------
  // GET /prefectures/:id TEST(findOne)
  // 正常系/404/400
  //---------------------------------------------
  describe('GET /prefectures/:id', () => {
    // 石川県の id(seed 実行時に DB で採番されるため、固定値では書けない)
    const ishikawaCode = '17';
    let ishikawaId: string;
    const NOT_EXIST_ID = '8c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';

    // 前準備: code(seed で固定の '17')から、石川県の id を取得しておく
    beforeAll(async () => {
      const res = await request(app.getHttpServer())
        .get(`/prefectures/code/${ishikawaCode}`)
        .expect(200);
      ishikawaId = (res.body as PrefectureResponseDto).id;
    });

    // 17 石川県
    it('正常系： id に紐づく都道府県の詳細が返却されること', async () => {
      // test対象API呼び出し
      // HTTP サーバーにリクエストを送って、レスポンスを検証するためのテスト用ライブラリ
      // ① request(app.getHttpServer()): どのサーバーに送るか
      const res = await request(app.getHttpServer())
        // ② メソッドとPath(GET /prefectures/:id)
        .get(`/prefectures/${ishikawaId}`)
        // ③ ステータス検証
        .expect(200);

      // res.body は any 型なので、as でlintエラー防止
      const body = res.body as PrefectureResponseDto;

      // 期待値作成： body
      // ⭐️このコードいいね： dto[]からdtoを取得して、...dtoで{}にdtoを展開して、idを上書き
      // 期待値作成： body(石川県の期待値を取り出し、id だけ API で取得した値に差し替える)
      const expectedPrefectureDto = {
        ...createExpectedPrefectureResponseDtos().find(
          (prefectureDto) => prefectureDto.code === ishikawaCode,
        )!,
        id: ishikawaId,
      };

      // 検証: body
      // toMatchObject: 期待値に書いた項目だけを比べる(書いていない項目は無視)
      expect(body).toMatchObject(expectedPrefectureDto);
    });

    it('異常系： 存在しない id(UUID 形式)の場合、404(Not Found)が返却されること', async () => {
      await request(app.getHttpServer())
        .get(`/prefectures/${NOT_EXIST_ID}`)
        .expect(404);
    });

    it('異常系： id が UUID 形式でない場合、400(Bad Request)が返却されること', async () => {
      // ParseUUIDPipe が弾くので、QueryService は呼ばれない(UT では確認できなかった部分)
      await request(app.getHttpServer()).get('/prefectures/abc').expect(400);
    });
  });
});

/**
 * 期待値：Prefecture Response DTO (PrefectureResponseDto) [] 作成 ※findAllPaginated()用
 *
 * ※id は seed 実行時に DB で決まる UUID のため、値ではなく
 * 「文字列であること」だけを検証する
 *
 * @returns Prefecture Response DTO []
 */
const createExpectedPrefectureResponseDtos = (): PrefectureResponseDto[] =>
  [
    // 北海道
    {
      // id・regionId は seed 実行時に DB で決まる UUID のため、値ではなく「文字列であること」だけを検証する
      id: expect.any(String) as string,
      code: '01',
      name: '北海道',
      kanaName: 'ホッカイドウ',
      kanaEn: 'Hokkaido',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '北海道',
    } satisfies PrefectureResponseDto,
    // 東北
    {
      id: expect.any(String) as string,
      code: '02',
      name: '青森県',
      kanaName: 'アオモリケン',
      kanaEn: 'Aomori-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '東北',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '03',
      name: '岩手県',
      kanaName: 'イワテケン',
      kanaEn: 'Iwate-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '東北',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '04',
      name: '宮城県',
      kanaName: 'ミヤギケン',
      kanaEn: 'Miyagi-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '東北',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '05',
      name: '秋田県',
      kanaName: 'アキタケン',
      kanaEn: 'Akita-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '東北',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '06',
      name: '山形県',
      kanaName: 'ヤマガタケン',
      kanaEn: 'Yamagata-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '東北',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '07',
      name: '福島県',
      kanaName: 'フクシマケン',
      kanaEn: 'Fukushima-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '東北',
    } satisfies PrefectureResponseDto,
    // 関東
    {
      id: expect.any(String) as string,
      code: '08',
      name: '茨城県',
      kanaName: 'イバラキケン',
      kanaEn: 'Ibaraki-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '関東',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '09',
      name: '栃木県',
      kanaName: 'トチギケン',
      kanaEn: 'Tochigi-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '関東',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '10',
      name: '群馬県',
      kanaName: 'グンマケン',
      kanaEn: 'Gunma-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '関東',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '11',
      name: '埼玉県',
      kanaName: 'サイタマケン',
      kanaEn: 'Saitama-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '関東',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '12',
      name: '千葉県',
      kanaName: 'チバケン',
      kanaEn: 'Chiba-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '関東',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '13',
      name: '東京都',
      kanaName: 'トウキョウト',
      kanaEn: 'Tokyo-to',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '関東',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '14',
      name: '神奈川県',
      kanaName: 'カナガワケン',
      kanaEn: 'Kanagawa-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '関東',
    } satisfies PrefectureResponseDto,
    // 中部
    {
      id: expect.any(String) as string,
      code: '15',
      name: '新潟県',
      kanaName: 'ニイガタケン',
      kanaEn: 'Niigata-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中部',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '16',
      name: '富山県',
      kanaName: 'トヤマケン',
      kanaEn: 'Toyama-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中部',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '17',
      name: '石川県',
      kanaName: 'イシカワケン',
      kanaEn: 'Ishikawa-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中部',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '18',
      name: '福井県',
      kanaName: 'フクイケン',
      kanaEn: 'Fukui-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中部',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '19',
      name: '山梨県',
      kanaName: 'ヤマナシケン',
      kanaEn: 'Yamanashi-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中部',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '20',
      name: '長野県',
      kanaName: 'ナガノケン',
      kanaEn: 'Nagano-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中部',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '21',
      name: '岐阜県',
      kanaName: 'ギフケン',
      kanaEn: 'Gifu-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中部',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '22',
      name: '静岡県',
      kanaName: 'シズオカケン',
      kanaEn: 'Shizuoka-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中部',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '23',
      name: '愛知県',
      kanaName: 'アイチケン',
      kanaEn: 'Aichi-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中部',
    } satisfies PrefectureResponseDto,
    // 近畿
    {
      id: expect.any(String) as string,
      code: '24',
      name: '三重県',
      kanaName: 'ミエケン',
      kanaEn: 'Mie-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '近畿',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '25',
      name: '滋賀県',
      kanaName: 'シガケン',
      kanaEn: 'Shiga-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '近畿',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '26',
      name: '京都府',
      kanaName: 'キョウトフ',
      kanaEn: 'Kyoto-fu',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '近畿',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '27',
      name: '大阪府',
      kanaName: 'オオサカフ',
      kanaEn: 'Osaka-fu',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '近畿',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '28',
      name: '兵庫県',
      kanaName: 'ヒョウゴケン',
      kanaEn: 'Hyogo-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '近畿',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '29',
      name: '奈良県',
      kanaName: 'ナラケン',
      kanaEn: 'Nara-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '近畿',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '30',
      name: '和歌山県',
      kanaName: 'ワカヤマケン',
      kanaEn: 'Wakayama-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '近畿',
    } satisfies PrefectureResponseDto,
    // 中国
    {
      id: expect.any(String) as string,
      code: '31',
      name: '鳥取県',
      kanaName: 'トットリケン',
      kanaEn: 'Tottori-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中国',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '32',
      name: '島根県',
      kanaName: 'シマネケン',
      kanaEn: 'Shimane-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中国',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '33',
      name: '岡山県',
      kanaName: 'オカヤマケン',
      kanaEn: 'Okayama-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中国',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '34',
      name: '広島県',
      kanaName: 'ヒロシマケン',
      kanaEn: 'Hiroshima-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中国',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '35',
      name: '山口県',
      kanaName: 'ヤマグチケン',
      kanaEn: 'Yamaguchi-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '中国',
    } satisfies PrefectureResponseDto,
    // 四国
    {
      id: expect.any(String) as string,
      code: '36',
      name: '徳島県',
      kanaName: 'トクシマケン',
      kanaEn: 'Tokushima-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '四国',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '37',
      name: '香川県',
      kanaName: 'カガワケン',
      kanaEn: 'Kagawa-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '四国',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '38',
      name: '愛媛県',
      kanaName: 'エヒメケン',
      kanaEn: 'Ehime-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '四国',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '39',
      name: '高知県',
      kanaName: 'コウチケン',
      kanaEn: 'Kochi-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '四国',
    } satisfies PrefectureResponseDto,
    // 九州
    {
      id: expect.any(String) as string,
      code: '40',
      name: '福岡県',
      kanaName: 'フクオカケン',
      kanaEn: 'Fukuoka-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '九州',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '41',
      name: '佐賀県',
      kanaName: 'サガケン',
      kanaEn: 'Saga-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '九州',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '42',
      name: '長崎県',
      kanaName: 'ナガサキケン',
      kanaEn: 'Nagasaki-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '九州',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '43',
      name: '熊本県',
      kanaName: 'クマモトケン',
      kanaEn: 'Kumamoto-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '九州',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '44',
      name: '大分県',
      kanaName: 'オオイタケン',
      kanaEn: 'Oita-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '九州',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '45',
      name: '宮崎県',
      kanaName: 'ミヤザキケン',
      kanaEn: 'Miyazaki-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '九州',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '46',
      name: '鹿児島県',
      kanaName: 'カゴシマケン',
      kanaEn: 'Kagoshima-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '九州',
    } satisfies PrefectureResponseDto,
    {
      id: expect.any(String) as string,
      code: '47',
      name: '沖縄県',
      kanaName: 'オキナワケン',
      kanaEn: 'Okinawa-ken',
      status: 'published',
      statusLabel: '反映中',
      regionId: expect.any(String) as string,
      regionName: '九州',
    } satisfies PrefectureResponseDto,
  ] satisfies PrefectureResponseDto[];

/**
 * 期待値：Paginated Prefecture Response DTO (PaginatedPrefectureResponseDto) [] 作成 ※findAllPaginated()用
 *
 * ※id は seed 実行時に DB で決まる UUID のため、値ではなく
 * 「文字列であること」だけを検証する
 *
 * @param overrides 項目の上書きパラメーター
 * @returns Paginated Prefecture Response DTO []
 */
const createExpectedPaginatedPrefectureResponseDto = (
  dto?: PrefectureResponseDto[],
  overrides: Partial<{ totalCount: number; page: number; size: number }> = {},
): PaginatedPrefectureResponseDto => {
  if (!dto) {
    const page = overrides.page ?? 1;
    const size = overrides.size ?? 20;
    dto = createExpectedPrefectureResponseDtos().slice(
      (page - 1) * size,
      page * size,
    );
  }

  return {
    data: dto,
    meta: {
      totalCount: 47,
      page: 1,
      size: 20,
      ...overrides,
    } satisfies PrefecturePaginationMetaDto,
  } satisfies PaginatedPrefectureResponseDto;
};
