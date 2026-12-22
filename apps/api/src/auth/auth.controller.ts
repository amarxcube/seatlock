import { Body, Controller, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import { API_PREFIX } from '@seatlock/shared';
import type { CookieOptions, Request, Response } from 'express';
import { AppError } from '../common/app-error.js';
import { PasswordResetService } from '../password-reset/password-reset.service.js';
import { HOUR, MINUTE, RateLimit, perEmail, perIp } from '../rate-limit/rate-limit.guard.js';
import {
  type ClientInfo,
  REFRESH_TOKEN_MS,
  type Session,
  SessionsService,
} from '../sessions/sessions.service.js';
import { Public } from './auth.decorators.js';
import {
  type AuthResponse,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  toAuthResponse,
} from './auth.dto.js';
import { AuthService } from './auth.service.js';

const REFRESH_COOKIE = 'sl_refresh';
const COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: `${API_PREFIX}/auth`,
};

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  /** operationId: register */
  @Post('register')
  @RateLimit(perIp(5, MINUTE), perEmail(20, HOUR))
  @Header('Cache-Control', 'no-store')
  async register(
    @Body() body: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return signIn(res, await this.auth.register(body, clientInfo(req)));
  }

  /** operationId: login */
  @Post('login')
  @HttpCode(200)
  @RateLimit(perIp(5, MINUTE), perEmail(20, HOUR))
  @Header('Cache-Control', 'no-store')
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return signIn(res, await this.auth.login(body, clientInfo(req)));
  }

  /** operationId: refresh */
  @Post('refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const token = refreshCookie(req);
    if (!token) throw new AppError('REFRESH_INVALID');
    try {
      return signIn(res, await this.sessions.refresh(token, clientInfo(req)));
    } catch (error) {
      // The cookie is useless now; dropping it saves the browser from sending it again.
      if (error instanceof AppError) res.clearCookie(REFRESH_COOKIE, COOKIE_OPTIONS);
      throw error;
    }
  }

  /** operationId: logout */
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const token = refreshCookie(req);
    if (token) await this.sessions.end(token);
    res.clearCookie(REFRESH_COOKIE, COOKIE_OPTIONS);
  }

  /** operationId: forgotPassword — the same answer whether or not the account exists. */
  @Post('forgot-password')
  @HttpCode(202)
  @RateLimit(perIp(5, MINUTE), perEmail(20, HOUR))
  async forgotPassword(@Body() body: ForgotPasswordDto): Promise<void> {
    await this.passwordReset.request(body.email);
  }

  /** operationId: resetPassword */
  @Post('reset-password')
  @HttpCode(204)
  @RateLimit(perIp(5, MINUTE))
  async resetPassword(@Body() body: ResetPasswordDto): Promise<void> {
    await this.passwordReset.reset(body.token, body.password);
  }
}

function signIn(res: Response, session: Session): AuthResponse {
  res.cookie(REFRESH_COOKIE, session.refreshToken, { ...COOKIE_OPTIONS, maxAge: REFRESH_TOKEN_MS });
  return toAuthResponse(session);
}

function refreshCookie(req: Request): string | undefined {
  const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function clientInfo(req: Request): ClientInfo {
  return { ip: req.ip, userAgent: req.get('user-agent') };
}
