import { UserStatus } from '../generated/prisma/client';

export type RequestUser = {
  id: string;
  name: string;
  status: UserStatus;
};
