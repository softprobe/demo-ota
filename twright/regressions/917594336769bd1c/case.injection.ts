export function handle(ctx: any, state: any, normal: () => any) {
  if (ctx.operation !== 'retrieve' || ctx.attempt !== 1) throw Error('Expected one airline lookup')
  const answer = normal()
  const order = answer.body.IATA_OrderViewRS.Response.Order
  if (order.BookingRefID !== state.confirmation || order.StatusCode !== 'CONFIRMED' ||
      order.PaymentInfo.paymentStatus !== 'PAID') throw Error('Unexpected airline fixture')
  return answer
}
