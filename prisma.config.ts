// ■Prisma CLI(db push・generate・db seed など)の設定ファイル
// Prisma 7 から、接続先(url)と seed のコマンドはここに書く(schema.prisma・package.json からは移した)
import { config } from 'dotenv';
import { defineConfig, env } from 'prisma/config';

// Prisma 7 から .env は自動で読まれなくなったので、自分で読み込む
// ・すでに環境変数があるときは上書きしない(dotenv の既定)。そのため e2e の
//   `dotenv -e .env.test -- prisma ...` では、.env.test の値がそのまま使われる
// ・quiet: dotenv 17 の読み込みログを出さない
config({ quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    // npx prisma db seed で実行するコマンド
    seed: 'ts-node prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
