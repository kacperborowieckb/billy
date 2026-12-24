export type SourceData =
  | null
  | boolean
  | number
  | string
  | readonly SourceData[]
  | { readonly [name: string]: SourceData };

export interface PageSource {
  readonly label: string;
  readonly data: SourceData;
  readonly readAt: string;
  readonly problem?: string;
}

export type PageSources = Readonly<Record<string, PageSource>>;

export interface PageDrawing {
  readonly name: string;
  readonly layout: string;
  readonly sources: PageSources;
  readonly locale: string;
  readonly timeZone: string;
}

export interface PageAppearance {
  readonly theme?: "light" | "dark";
  readonly textScale?: number;
}

export type PageTableCell = number | string;

export interface PageTable {
  readonly name: string;
  readonly rows: readonly (readonly PageTableCell[])[];
}

export type PageProblemKind =
  | "unknown_value"
  | "wrong_type"
  | "unknown_part"
  | "missing_name";

export interface PageProblem {
  readonly kind: PageProblemKind;
  readonly at: string;
}
