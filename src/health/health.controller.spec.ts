import { HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { HealthResponseDto } from './dto/health-response.dto';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

describe('HealthController', () => {
  const status = jest.fn();
  const check = jest.fn<Promise<HealthResponseDto>, []>();
  const controller = new HealthController({
    check,
  } as unknown as HealthService);
  const response = { status } as unknown as Response;

  beforeEach(() => jest.resetAllMocks());

  it('answers 200 when every dependency is up', async () => {
    const health: HealthResponseDto = {
      status: 'ok',
      checks: { postgres: 'up', redis: 'up' },
    };
    check.mockResolvedValue(health);

    await expect(controller.check(response)).resolves.toBe(health);
    expect(status).not.toHaveBeenCalled();
  });

  it('answers 503 when a dependency is down', async () => {
    const health: HealthResponseDto = {
      status: 'error',
      checks: { postgres: 'up', redis: 'down' },
    };
    check.mockResolvedValue(health);

    await expect(controller.check(response)).resolves.toBe(health);
    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
  });
});
