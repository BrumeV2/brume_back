import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { requestContext } from '../logging/request-logging';

export const RequestId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const http = ctx.switchToHttp();
    return requestContext(http.getRequest(), http.getResponse()).requestId;
  },
);
