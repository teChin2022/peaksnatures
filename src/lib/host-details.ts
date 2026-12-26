// What a host's own details must look like: the profile page asks before sending, the route that saves them decides.

export const digitsOf = (value: string) => value.replace(/\D/g, "");

/** Ten digits from 0: where SMS alerts go, and the number guests call. */
export const isHostPhone = (value: string) => /^0\d{9}$/.test(digitsOf(value));

/** A PromptPay id is a phone (10 digits), a national id (13) or an e-wallet (15). */
export const isPromptpayId = (value: string) => isHostPhone(value) || [13, 15].includes(digitsOf(value).length);

/** Thai account numbers run from 10 digits to 15. */
export const isBankAccount = (value: string) => /^\d{10,15}$/.test(digitsOf(value));

export const isPin = (value: string) => /^\d{4,6}$/.test(value);
