import { Module } from '@nestjs/common';
import { SecretCipher } from './secret-cipher.service';
import { SignatureService } from './signature.service';

@Module({
  providers: [SecretCipher, SignatureService],
  exports: [SecretCipher, SignatureService],
})
export class SigningModule {}
