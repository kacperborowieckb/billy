import { describe, expect, it } from "vitest";

import {
  asksForDeposit,
  namesExtra,
} from "../../src/prepared-form/form-words.ts";

describe(asksForDeposit, () => {
  it.each([
    "A deposit of £20 is required and will not be refunded.",
    "Non-refundable deposit: 20 GBP",
    "Wymagany zadatek 50 zł. Zadatek nie podlega zwrotowi.",
    "Anzahlung 20 EUR, nicht erstattungsfähig",
    "No pets, a deposit is required",
    "We do not refund the deposit",
    "We cannot hold your table without a deposit of £20.",
    "Booking is not possible without a deposit",
    "Deposits are required for all bookings.",
    "Bookings are not valid unless a deposit is paid",
    "We do not confirm bookings till a deposit is paid",
    "Nie potwierdzimy rezerwacji przed wpłatą zadatku",
    "Rezerwacja nie jest ważna bez wpłaty zadatku",
    "Ohne Anzahlung keine Reservierung",
  ])("sees the deposit in %j", (text) => {
    expect(asksForDeposit(text)).toBe(true);
  });

  it.each([
    "No deposit is needed.",
    "You do not have to pay a deposit",
    "You don't need a deposit",
    "A deposit is not required",
    "Rezerwacja bez zadatku",
    "Zadatek nie jest wymagany",
    "Keine Anzahlung",
    "Table for 2 at 19:00",
  ])("sees no deposit in %j", (text) => {
    expect(asksForDeposit(text)).toBe(false);
  });
});

describe(namesExtra, () => {
  it.each([
    "I agree to receive emails about events",
    "Zgadzam się na otrzymywanie informacji o nowościach",
  ])("takes %j as an extra", (name) => {
    expect(namesExtra(name)).toBe(true);
  });

  it("does not take the terms as an extra", () => {
    expect(namesExtra("Akceptuję regulamin i politykę prywatności")).toBe(
      false
    );
  });
});
