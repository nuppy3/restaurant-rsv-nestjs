import { getUniqueConstraintFields } from './prisma-unique-constraint';

describe('getUniqueConstraintFields', () => {
  it('正常系： constraint.fields がある場合、項目名をカンマ区切りで返すこと', () => {
    // meta 作成
    const meta = buildMockMeta({ fields: ['prefectureId', 'slug'] });

    // test対象呼び出し
    const result = getUniqueConstraintFields(meta);

    // 検証
    expect(result).toBe('prefectureId, slug');
  });

  it.each([
    ['City_slug_key', 'slug'],
    ['District_cityId_code_key', 'cityId, code'],
  ])('正常系： 制約名が %s の場合、%s を返すこと', (index, expected) => {
    // meta 作成
    const meta = buildMockMeta({ index });

    // test対象呼び出し
    const result = getUniqueConstraintFields(meta);

    // 検証
    expect(result).toBe(expected);
  });

  it.each([
    ['meta が undefined', undefined],
    ['constraint がない', { modelName: 'City' }],
    ['制約名の形式が違う', buildMockMeta({ index: 'custom_unique_index' })],
  ])('異常系： %s の場合、不明なフィールドを返すこと', (_, meta) => {
    // test対象呼び出し
    const result = getUniqueConstraintFields(meta);

    // 検証
    expect(result).toBe('不明なフィールド');
  });
});

// Prisma 7 の P2002 の meta を作る
function buildMockMeta(constraint: { fields?: string[]; index?: string }) {
  return {
    driverAdapterError: { cause: { constraint } },
    modelName: 'City',
  };
}
