export function handle(ctx: any, state: any, normal: () => any) {
  if (ctx.operation === "retrieve" && ctx.attempt === 1) {
    return ctx.timeout("read");
  }
  return normal();
}
