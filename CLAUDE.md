# restaurant-rsv-nestjs

レストラン予約サービスのバックエンド(NestJS + Prisma + PostgreSQL)。フルDDD(Domain / Infrastructure / Application / Query / Presentation)で作っている。
フロントは別リポジトリ(restaurant-rsv-nextjs)。

## コマンド
- 起動: `npm run start:dev`(ポート 4000。Swagger は /api-docs、GraphQL は /graphql)
- DB: `docker compose up -d`(コンテナ restaurant-rsv-postgres、ホストのポート 5433)
- スキーマ反映: `npx prisma db push` → `npx prisma generate`(migrate は使わない。本番前に baseline 化する)
- seed: `npx prisma db seed`(何回実行しても同じ結果になる)
- UT: `npm test` / 対象を絞るなら `npx jest src/cities`
- e2e: `npm run test:e2e`(`.env.test` の e2e 専用 DB に db push と seed をしてから実行する)
- lint: `npx eslint <ファイル>`(`npm run lint` は `--fix` 付きでソースを書き換える)
- Node は 22 系で固定(`.nvmrc`・`engines`)

## アーキテクチャ
- 構成: DDD のレイヤードアーキテクチャ + 依存性逆転(Repository の Port を `domain/` に置き、`infrastructure/` で実装する)
- 1つの集約 = 1つのモジュール(`src/<複数形>/`)
  - `domain/`: Entity(`createNew` / `reconstitute` / `toSnapshot`、状態遷移は `publish` / `unpublish` / `suspend`)、Factory、Repository Port、例外(DomainException)、DomainService(他の集約をまたぐルール)
  - `infrastructure/`: Mapper(Entity ⇔ Prisma)、Repository(`save` は upsert、P2002 → 409)
  - `application/`: Command と Application Service(更新系のユースケース)
  - `query/`: QueryService と Read Model(参照系。CQRS なので集約をまたいだ join をしてよい)
  - `presentation/rest/`: controller と DTO(`statusLabel` は getter、更新系は `AuthGuard('jwt')`)
- お手本: City(`src/cities/`)。Prefecture・District も同じ形。Region は id 化の前の古い形、Store は DDD 化の前(DDD-lite)
- ライフサイクル: 作成すると editing 固定 / published の間は更新できない / 削除は論理削除(suspended)
- 固定ルート(`code/:code`・`options`・`tree`・`covered`)は `:id` より前に定義する。`:id` には `ParseUUIDPipe` を付ける

## 開発の流れ
- Jira(SI プロジェクト)のサブタスクごとに、GitHub issue(`claude-managed` ラベル)→ 最新の main から `feature/SI-xxx` → PR(→ main)。マージしてから次へ進む
- issue と PR は `.claude/skills/` のスキル(jira-to-github-issue / diff-to-github-pr)に従う
- Jira・issue・PR への書き込み、コミット、push は、内容を提示して承認をもらってから行う(全自動のときは除く。下の「実装の進め方」を参照)
- コミットメッセージ: 1行目は `feat:SI-xxx <概要>`(テストのみなら `test:SI-xxx`、複数のサブタスクなら `SI-xxx-yyy`)。末尾に Co-Authored-By
- 依存の更新で `npm audit fix --force` と `--legacy-peer-deps` は使わない
- `.env`・`.env.test` はコミットしない

## 実装の進め方(3パターン)
どれで進めるかは、作業の始めにユーザー(全自動のときは workflow のプロンプト)が指示する。対話中で指示がなければ確認する。

- **ユーザーが実装する(学習のため)**
  - Claude はファイルを編集しない。頼まれた箇所だけ編集する
  - Claude はレビュー・質問への回答・build / test / lint の確認・Jira / issue / PR を担当する
- **Claude が実装する**
  - 1ファイルずつ書き、ユーザーが差分ビューで確認する。複数のファイルをまとめて書かない
  - 書く前に、お手本(City など)との違いを一言添える
  - 書き終えたら build / test / lint を通してから報告する
- **全自動(GitHub Actions などの非対話の実行)**
  - Claude が実装する。差分ビューでの確認と、事前の承認は不要(確認する相手がいないため、質問して止まらない)
  - `feature/SI-xxx` を切り、build / test / lint を通してから、コミット・push・PR の作成まで行う
  - 承認の代わりに、ユーザーが PR でレビューする。main へのマージはしない
  - Jira への書き込みはしない(issue・PR のみ)

共通:
- レビューは短く、「〇〇行目の A を B に直す」を1文で書く。比較の補足(「こちらは正しい」など)は書かない
- ガード節(`validateCanXxx`)にある将来のルールの例コメントは、意図して残している雛形なので削除を勧めない

## テストの書き方
- モックデータを作るヘルパーは名前に `Mock` を入れる(例: `buildMockCity`)
- テストデータの定数とヘルパーは、ファイルの一番下(describe の後)に置く。ただし、1か所でしか使わず全項目を渡すデータは、テストの中に直接書いてよい
- Application Service のテストは、戻り値を `expect(result.toSnapshot()).toMatchObject({...})` で検証する
- 各テストは「〇〇作成」「test対象呼び出し」「検証」のコメントで区切る
- e2e
  - UT で確認できないもの(ValidationPipe・ParseUUIDPipe・認証・ルーティング・本物の DB)と主な正常系を、エラーの種類ごとに代表1件ずつ書く
  - seed で採番される id は `expect.any(String) as string`。`:id` のテストは `beforeAll` で `code/:code` から id を取る
  - 更新系はテストデータを seed と重ならない code・slug で作り、`beforeAll` と `afterAll` で物理削除する
