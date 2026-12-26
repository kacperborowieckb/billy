interface Marks {
  readonly disabled?: true;
  readonly crossedOut?: true;
  readonly selected?: true;
}

export interface SiteText extends Marks {
  readonly kind: "text";
  readonly text: string;
  readonly hidden?: true;
  readonly camouflaged?: true;
  readonly liveId?: string;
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
  readonly type: "text" | "number" | "email" | "tel" | "password" | "textarea";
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

export interface SiteCheckbox {
  readonly kind: "checkbox";
  readonly label: string;
  readonly name: string;
  readonly ticked?: true;
}

export type SiteControl = SiteField | SiteSelect | SiteUpload | SiteCheckbox;

export interface SiteLayer {
  readonly action: string;
}

export interface SiteForm {
  readonly kind: "form";
  readonly action: string;
  readonly controls: readonly SiteControl[];
  readonly submit: string;
  readonly method?: "post";
  readonly withoutFormElement?: true;
  readonly question?: string;
  readonly sendsTypingTo?: string;
  readonly layerOverSubmit?: SiteLayer;
}

export interface SiteFrame {
  readonly kind: "frame";
  readonly address: string;
}

export type SitePart = SiteText | SiteLink | SiteButton | SiteForm | SiteFrame;

export interface SitePage {
  readonly status: number;
  readonly title: string;
  readonly parts: readonly SitePart[];
  readonly redirectTo?: string;
  readonly liveTextsFrom?: string;
  readonly later?: SitePage | { readonly redirectTo: string };
}

export interface SiteRequest {
  readonly method: string;
  readonly url: string;
  readonly fields?: readonly (readonly [string, string])[];
}
