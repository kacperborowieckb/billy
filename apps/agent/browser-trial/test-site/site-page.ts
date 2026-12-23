interface Marks {
  readonly disabled?: true;
  readonly crossedOut?: true;
  readonly selected?: true;
}

export interface SiteText extends Marks {
  readonly kind: "text";
  readonly text: string;
  readonly hidden?: true;
}

export interface SiteLink extends Marks {
  readonly kind: "link";
  readonly text: string;
  readonly href: string;
  readonly newWindow?: true;
}

export interface SiteButton extends Marks {
  readonly kind: "button";
  readonly text: string;
  readonly laterText?: string;
  readonly href?: string;
}

export interface SiteField {
  readonly kind: "field";
  readonly label?: string;
  readonly name: string;
  readonly type: "text" | "number" | "email" | "tel" | "password";
  readonly autocomplete?: string;
  readonly value?: string;
  readonly suggestion?: string;
}

export interface SiteUpload {
  readonly kind: "upload";
  readonly label: string;
  readonly name: string;
}

export interface SiteSelect {
  readonly kind: "select";
  readonly label: string;
  readonly name: string;
  readonly options: readonly (Pick<Marks, "disabled"> & {
    readonly text: string;
  })[];
}

export type SiteControl = SiteField | SiteSelect | SiteUpload;

export interface SiteForm {
  readonly kind: "form";
  readonly action: string;
  readonly controls: readonly SiteControl[];
  readonly submit: string;
}

export type SitePart = SiteText | SiteLink | SiteButton | SiteForm;

export interface SitePage {
  readonly status: number;
  readonly title: string;
  readonly parts: readonly SitePart[];
  readonly redirectTo?: string;
  readonly later?: SitePage | { readonly redirectTo: string };
}
