export function jsonError(message: string, status = 400): Response {
  return Response.json(
    {
      error: message,
    },
    {
      status,
    },
  );
}

export function asErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "请求失败。";
}
