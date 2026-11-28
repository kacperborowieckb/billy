export interface AllowRuleTarget {
  readonly catalogId: string;
  readonly tool: string;
}

export interface AllowRuleSubject extends AllowRuleTarget {
  readonly fingerprint: string;
}
