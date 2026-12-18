import {
  ArgumentsHost,
  Catch,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '../generated/prisma/client';

@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter extends BaseExceptionFilter {
  override catch(
    exception: Prisma.PrismaClientKnownRequestError,
    host: ArgumentsHost,
  ): void {
    const mapped =
      exception.code === 'P2002'
        ? new ConflictException('Resource already exists')
        : exception.code === 'P2025'
          ? new NotFoundException('Resource not found')
          : exception;
    super.catch(mapped, host);
  }
}
