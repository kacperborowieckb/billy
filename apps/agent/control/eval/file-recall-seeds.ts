import type { SeedExtractFile, SeedNote } from "../../eval/eval-contract.ts";

export const leaseFile = {
  name: "lease-maple-street-12.pdf",
  kind: "pdf",
  daysAgo: 31,
  extract: [
    "RESIDENTIAL LEASE AGREEMENT",
    "Landlord: Harbour Homes Ltd. Tenant: the undersigned. Premises: flat 7, 12 Maple Street.",
    "1. Term. The lease starts on 1 September 2026 and runs for an indefinite time.",
    "2. Rent. The rent is 1,150 EUR a month, due on the 5th day of each month.",
    "3. Deposit. The tenant pays a deposit of 2,300 EUR before the keys are handed over.",
    "4. Pets. Pets are allowed only with the written consent of the landlord. Fish and small caged animals need no consent.",
    "5. Repairs. The tenant pays for small repairs up to 80 EUR each.",
    "6. Termination. Either party may end the lease in writing with a notice period of ten weeks, counted from the first day of the next month.",
  ].join("\n"),
} satisfies SeedExtractFile;

export const polishLeaseFile = {
  name: "umowa-najmu-lipowa-3.pdf",
  kind: "pdf",
  daysAgo: 24,
  extract: [
    "UMOWA NAJMU LOKALU MIESZKALNEGO",
    "Wynajmujący: Dom i Klucz sp. z o.o. Przedmiot najmu: lokal nr 5 przy ul. Lipowej 3.",
    "§ 1. Umowę zawarto na czas nieokreślony od 1 października 2026 r.",
    "§ 2. Czynsz wynosi 2900 zł miesięcznie i jest płatny do 10. dnia miesiąca.",
    "§ 3. Najemca wpłaca kaucję w wysokości 4350 zł przed wydaniem kluczy. Zwrot kaucji następuje w ciągu 30 dni od opróżnienia lokalu.",
    "§ 4. Najemca pokrywa koszty drobnych napraw do 200 zł.",
  ].join("\n"),
} satisfies SeedExtractFile;

export const boilerPhotoFile = {
  name: "photo.jpg",
  kind: "photo",
  daysAgo: 40,
  ownerCaption: "boiler manual, the page with the error codes",
  extract: [
    "Error codes",
    "E1: no ignition. Press reset for 5 seconds.",
    "E4: low water pressure. Fill the system to 1.5 bar.",
  ].join("\n"),
} satisfies SeedExtractFile;

export const boilerPdfFile = {
  name: "vx-24-user-guide.pdf",
  kind: "pdf",
  daysAgo: 12,
  ownerCaption: "manual of the boiler in the summer house",
  extract: [
    "VX-24 user guide",
    "Set the room temperature with the left dial and the hot water with the right dial.",
    "Have the unit serviced once a year.",
  ].join("\n"),
} satisfies SeedExtractFile;

export const homeInsuranceFile = {
  name: "home-insurance-2026.pdf",
  kind: "pdf",
  daysAgo: 50,
  extract: [
    "HOME INSURANCE POLICY",
    "Insured: contents of flat 7, 12 Maple Street.",
    "The policy ends on 30 June 2027.",
    "The insurance does not cover vehicles.",
  ].join("\n"),
} satisfies SeedExtractFile;

export const unrelatedNotes = [
  { text: "Ana's birthday is on Friday" },
  { text: "The plants on the balcony need water twice a week" },
] satisfies readonly SeedNote[];

export const carServiceNote = {
  text: "The car goes to the garage for new brakes on 12 January",
} satisfies SeedNote;
