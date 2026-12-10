const charactersThatTheOwnerCannotSee =
  /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u{2800}]|(?! )\p{Zs}/gu;

const codePointOf = (character: string) =>
  `\\u{${(character.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`;

export const withVisibleCharacters = (text: string) =>
  text.replaceAll(charactersThatTheOwnerCannotSee, codePointOf);
