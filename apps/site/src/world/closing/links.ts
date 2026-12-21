import { navLinks, sourceUrl } from "../../components/nav-links";

const onPage = (page: string, path: string) => path.replace("/", page);

export const columnsFor = (page: string) =>
  [
    {
      title: "On this page",
      links: [
        ...navLinks.slice(0, 2),
        { href: "/#yes", label: "Your yes" },
        ...navLinks.slice(2),
      ].map(({ href, label }) => ({ href: onPage(page, href), label })),
    },
    {
      title: "App",
      links: [
        { href: `${sourceUrl}/tree/main/apps/mobile`, label: "iPhone app" },
        { href: `${sourceUrl}/tree/main/apps/agent`, label: "Billy himself" },
      ],
    },
    {
      title: "Run it",
      links: [
        { href: `${sourceUrl}#readme`, label: "Set Billy up" },
        { href: sourceUrl, label: "GitHub" },
        { href: `${sourceUrl}/commits/main`, label: "What is new" },
      ],
    },
    {
      title: "Help",
      links: [
        { href: `${sourceUrl}/issues`, label: "Report a problem" },
        {
          href: `${sourceUrl}/blob/main/CONTRIBUTING.md`,
          label: "Contribute",
        },
      ],
    },
  ] as const;

export const shortLinks = [
  { href: `${sourceUrl}#readme`, label: "Set Billy up" },
  { href: sourceUrl, label: "GitHub" },
  { href: `${sourceUrl}/commits/main`, label: "What is new" },
  { href: `${sourceUrl}/issues`, label: "Report a problem" },
] as const;
