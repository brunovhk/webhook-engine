import {
  ArgumentsHost,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '../generated/prisma/client';
import { PrismaExceptionFilter } from './prisma-exception.filter';

describe('PrismaExceptionFilter', () => {
  const handle = jest.spyOn(BaseExceptionFilter.prototype, 'catch');
  const host = {} as ArgumentsHost;
  const known = (code: string): Prisma.PrismaClientKnownRequestError =>
    new Prisma.PrismaClientKnownRequestError('failed', {
      code,
      clientVersion: 'test',
    });

  beforeEach(() => handle.mockReset().mockImplementation(() => undefined));
  afterAll(() => handle.mockRestore());

  it.each([
    ['P2002', ConflictException],
    ['P2025', NotFoundException],
  ] as const)('turns %s into %p', (code, expected) => {
    new PrismaExceptionFilter().catch(known(code), host);

    expect(handle.mock.calls[0]?.[0]).toBeInstanceOf(expected);
  });

  it('leaves other Prisma errors to the default handler', () => {
    const error = known('P2034');

    new PrismaExceptionFilter().catch(error, host);

    expect(handle.mock.calls[0]?.[0]).toBe(error);
  });
});
