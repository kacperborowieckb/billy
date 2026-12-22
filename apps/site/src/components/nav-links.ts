// The site's main navigation, shared by the header and the mobile sheet.
export interface NavLink {
  href: string;
  label: string;
}

export const navLinks = [
  { href: "/#day", label: "A day with Billy" },
  { href: "/#yes", label: "Your yes" },
  { href: "/#faq", label: "Questions" },
  { href: "/#self-host", label: "Self-host" },
] as const;

export const sourceUrl = "https://github.com/kacperborowieckb/billy";
