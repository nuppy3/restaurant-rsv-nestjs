/**
 * Prisma の一意制約違反(P2002)のエラーから、重複した項目名を取り出す。
 *
 * Prisma 7(ドライバーアダプター)では meta.target(例: ['slug'])がなくなり、
 * meta.driverAdapterError.cause.constraint に、制約の項目名(fields)か制約名(index)が入る。
 * PostgreSQL では制約名(例: 'City_slug_key')だけが入るため、制約名から項目名を取り出す。
 *
 * @param meta P2002 のエラーの meta
 * @returns 重複した項目名(複数ならカンマ区切り)。分からない場合は '不明なフィールド'
 */
export function getUniqueConstraintFields(meta: unknown): string {
  const constraint = (meta as UniqueConstraintMeta | undefined)
    ?.driverAdapterError?.cause?.constraint;

  if (constraint?.fields?.length) {
    return constraint.fields.join(', ');
  }

  // Prisma が作る制約名は「モデル名_項目名1_項目名2_key」(例: 'City_slug_key' → 'slug')
  const fields = constraint?.index?.match(/^[^_]+_(.+)_key$/)?.[1];
  return fields ? fields.split('_').join(', ') : '不明なフィールド';
}

// P2002 の meta のうち、項目名の取り出しに使う部分の型
type UniqueConstraintMeta = {
  driverAdapterError?: {
    cause?: {
      constraint?: { fields?: string[]; index?: string };
    };
  };
};
