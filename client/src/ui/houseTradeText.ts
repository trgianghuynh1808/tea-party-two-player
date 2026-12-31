import { formatMoneyFull } from "@boba/shared";

/**
 * What buying or swapping a house does to the wallet, in words. `amount` < 0 = to pay. A purchase can give money back too:
 * furniture still in that place which the new house has no room for is sold with it.
 */
export const houseTradeText = (amount: number, pay = "trả"): string =>
  amount < 0 ? `${pay} ${formatMoneyFull(-amount)}` : amount > 0 ? `nhận lại ${formatMoneyFull(amount)}` : "không phải trả thêm";
