import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/**
 * PrismaServiceは以下のPrismaドキュメントのサンプルコードをコピーしている。
 * サンプルコードに、PrismaClientのimport文の修正と、ドライバーアダプターの指定を加えている。
 *
 * url:https://docs.nestjs.com/recipes/prisma#use-prisma-client-in-your-nestjs-services
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  // Prisma 7: 接続先を schema.prisma に書けなくなったため、ドライバーアダプター(PrismaPg)で渡す
  // DATABASE_URL は ConfigModule.forRoot() が .env から process.env に読み込んでいる
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
  }

  // onModuleInitはDBとの接続を確立するメソッド
  // このメソッドを通じて、アプリケーション起動時にDB接続が確立される
  async onModuleInit() {
    await this.$connect();
  }

  // onModuleDestroyはアプリケーション終了時(app.close())にDB接続を閉じるメソッド
  // Prisma 7 のドライバーアダプターは pg のコネクションプールを持つため、閉じないと e2e で Jest が終了しない
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
