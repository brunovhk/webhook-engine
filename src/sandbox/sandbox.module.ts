import { Module } from '@nestjs/common';
import { SigningModule } from '../signing/signing.module';
import { SandboxController } from './sandbox.controller';
import { SandboxService } from './sandbox.service';
import { SignatureGuard } from './signature.guard';

@Module({
  imports: [SigningModule],
  controllers: [SandboxController],
  providers: [SandboxService, SignatureGuard],
})
export class SandboxModule {}
