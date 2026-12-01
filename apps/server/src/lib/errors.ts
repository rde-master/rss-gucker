/** Fehler mit HTTP-Status und deutscher Meldung für die Oberfläche. */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const notFound = (what = 'Eintrag') =>
  new AppError(404, `${what} nicht gefunden`, 'not_found');
export const badRequest = (message: string, code?: string) => new AppError(400, message, code);
export const conflict = (message: string, code?: string) => new AppError(409, message, code);
export const forbidden = (message = 'Keine Berechtigung') =>
  new AppError(403, message, 'forbidden');
export const unauthorized = (message = 'Nicht angemeldet') =>
  new AppError(401, message, 'unauthorized');
