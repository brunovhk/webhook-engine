import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListEventsQueryDto, MetricsQueryDto } from './queries.dto';

describe('date filters', () => {
  it('turns ISO strings into dates for the events list', async () => {
    const query = plainToInstance(ListEventsQueryDto, {
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
    });

    await expect(validate(query)).resolves.toEqual([]);
    expect(query.from?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(query.to?.toISOString()).toBe('2026-01-02T00:00:00.000Z');
  });

  it('turns ISO strings into dates for the metrics window', async () => {
    const query = plainToInstance(MetricsQueryDto, {
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
    });

    await expect(validate(query)).resolves.toEqual([]);
    expect(query.from).toBeInstanceOf(Date);
    expect(query.to).toBeInstanceOf(Date);
  });

  it('accepts a metrics query without a window', async () => {
    await expect(
      validate(plainToInstance(MetricsQueryDto, {})),
    ).resolves.toEqual([]);
  });

  it.each([
    ['events', ListEventsQueryDto],
    ['metrics', MetricsQueryDto],
  ] as const)(
    'rejects a date that is not valid in the %s query',
    async (_name, Dto) => {
      const errors = await validate(
        plainToInstance(Dto, { from: 'yesterday' }),
      );

      expect(errors.map(({ property }) => property)).toEqual(['from']);
    },
  );
});
