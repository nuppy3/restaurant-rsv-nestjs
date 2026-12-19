import { UserStatus } from '../generated/prisma/client';

export type JwtPayload = {
  sub: string; // subjectの略: ユーザーの識別子 （ユーザーIDなど）
  userName: string;
  status: UserStatus;
};
