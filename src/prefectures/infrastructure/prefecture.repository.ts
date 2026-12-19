import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { getUniqueConstraintFields } from '../../common/infrastructure/prisma-unique-constraint';
import { PrismaService } from '../../prisma/prisma.service';
import { PrefectureRepositoryPort } from '../domain/prefecture.repository.port';
import { Prefecture } from '../domain/prefectures.model';
import { PrefectureMapper } from './prefecture.mapper';

/**
 * Prefecture Repository(Prisma実装)
 * Domain層が定義したPrefectureRepositoryPortを実装する
 */
@Injectable()
export class PrefectureRepository implements PrefectureRepositoryPort {
  constructor(private readonly prismaService: PrismaService) {}

  /**
   * idに紐づく都道府県を取得する。存在しない場合はNotFoundException
   */
  async findByIdOrFail(id: string): Promise<Prefecture> {
    const record = await this.prismaService.prefecture.findUnique({
      where: { id },
    });

    if (!record) {
      throw new NotFoundException(
        `idに関連する都道府県情報が存在しません!! prefectureId: ${id}`,
      );
    }

    return PrefectureMapper.toDomain(record);
  }

  /**
   * codeに紐づく都道府県を取得する。存在しない場合はNotFoundException
   */
  async findByCodeOrFail(code: string): Promise<Prefecture> {
    const record = await this.prismaService.prefecture.findUnique({
      where: { code },
    });

    if (!record) {
      throw new NotFoundException(
        `codeに関連する都道府県情報が存在しません!! code: ${code}`,
      );
    }

    return PrefectureMapper.toDomain(record);
  }

  /**
   * 都道府県を永続化する
   * DBに同じidが無ければcreate、あればupdateを行う(upsert)
   *
   * idはdomain(createNew)で採番済みで、新規作成でも常に値があるため、
   * 「idが空ならcreate」という判定はできない。そのためupsertでDB側に判定させる。
   * (Regionのupsertはダミーidを使っていたが、こちらはdomainが採番した本物のUUIDなので問題ない)
   *
   * @throws ConflictException codeが重複している場合(Prisma: P2002)
   */
  async save(prefecture: Prefecture, userId: string): Promise<Prefecture> {
    try {
      const record = await this.prismaService.prefecture.upsert({
        where: { id: prefecture.id },
        create: PrefectureMapper.toPrismaCreate(prefecture, userId),
        update: PrefectureMapper.toPrismaUpdate(prefecture, userId),
      });

      return PrefectureMapper.toDomain(record);
    } catch (e: unknown) {
      if (
        e &&
        typeof e === 'object' &&
        'code' in e &&
        'meta' in e &&
        e.code === 'P2002'
      ) {
        const field = getUniqueConstraintFields(e.meta);
        throw new ConflictException(`指定された ${field} は既に存在します。`);
      }
      throw e;
    }
  }
}
