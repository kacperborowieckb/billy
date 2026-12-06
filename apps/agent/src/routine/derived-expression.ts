import { Option, Result } from "effect";

export const operators = ["+", "-", "*", "/"] as const;

export type Operator = (typeof operators)[number];

export const formulaNames = ["e1rm"] as const;

export type FormulaName = (typeof formulaNames)[number];

export type Expression =
  | { readonly _tag: "Constant"; readonly value: number }
  | { readonly _tag: "Field"; readonly key: string }
  | {
      readonly _tag: "Operation";
      readonly operator: Operator;
      readonly left: Expression;
      readonly right: Expression;
    }
  | {
      readonly _tag: "Formula";
      readonly name: FormulaName;
      readonly weight: Expression;
      readonly reps: Expression;
    };

export const maxExpressionCharacters = 200;

type Token =
  | { readonly _tag: "Number"; readonly value: number }
  | { readonly _tag: "Name"; readonly name: string }
  | { readonly _tag: "Symbol"; readonly symbol: string };

const symbolAliases: Readonly<Record<string, string>> = {
  "×": "*",
  "÷": "/",
};

const tokenPattern =
  /\s*(?:(?<number>\d+(?:\.\d+)?)|(?<name>[a-z][a-z0-9_]*)|(?<symbol>[-+*/×÷(),]))/uy;

const tokenOf = (
  groups: Readonly<Record<string, string | undefined>>
): Token => {
  const { number, name, symbol = "" } = groups;
  if (number !== undefined) {
    return { _tag: "Number", value: Number(number) };
  }
  if (name !== undefined) {
    return { _tag: "Name", name };
  }
  return { _tag: "Symbol", symbol: symbolAliases[symbol] ?? symbol };
};

const tokensOf = (text: string): Result.Result<readonly Token[], string> => {
  const tokens: Token[] = [];
  const end = text.trimEnd().length;
  let position = 0;
  while (position < end) {
    tokenPattern.lastIndex = position;
    const groups = tokenPattern.exec(text)?.groups;
    if (groups === undefined) {
      return Result.fail(
        `"${text.slice(position).trim()}" is not a field, a number, + - * /, or e1rm(weight, reps)`
      );
    }
    position = tokenPattern.lastIndex;
    tokens.push(tokenOf(groups));
  }
  return Result.succeed(tokens);
};

class ExpressionParser {
  private index = 0;

  private readonly tokens: readonly Token[];

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  parse(): Result.Result<Expression, string> {
    const expression = this.sum();
    if (Result.isSuccess(expression) && this.index < this.tokens.length) {
      return Result.fail("the expression has extra text at its end");
    }
    return expression;
  }

  private peekSymbol(): string | undefined {
    const token = this.tokens[this.index];
    return token?._tag === "Symbol" ? token.symbol : undefined;
  }

  private binary(
    symbols: readonly string[],
    operand: () => Result.Result<Expression, string>
  ): Result.Result<Expression, string> {
    let left = operand();
    let symbol = this.peekSymbol();
    while (
      Result.isSuccess(left) &&
      symbol !== undefined &&
      symbols.includes(symbol)
    ) {
      this.index += 1;
      const right = operand();
      if (Result.isFailure(right)) {
        return right;
      }
      left = Result.succeed({
        _tag: "Operation",
        operator: symbol as Operator,
        left: left.success,
        right: right.success,
      });
      symbol = this.peekSymbol();
    }
    return left;
  }

  private sum() {
    return this.binary(["+", "-"], () => this.product());
  }

  private product() {
    return this.binary(["*", "/"], () => this.factor());
  }

  private expect(symbol: string): Result.Result<void, string> {
    if (this.peekSymbol() !== symbol) {
      return Result.fail(`the expression needs "${symbol}"`);
    }
    this.index += 1;
    return Result.succeed(undefined);
  }

  private formula(name: string): Result.Result<Expression, string> {
    if (!formulaNames.includes(name as FormulaName)) {
      return Result.fail(
        `${name}() is not a formula; the formula is e1rm(weight, reps)`
      );
    }
    return Result.gen(this, function* formulaArguments() {
      yield* this.expect("(");
      const weight = yield* this.sum();
      yield* this.expect(",");
      const reps = yield* this.sum();
      yield* this.expect(")");
      return {
        _tag: "Formula",
        name: name as FormulaName,
        weight,
        reps,
      } satisfies Expression;
    });
  }

  private factor(): Result.Result<Expression, string> {
    const token = this.tokens[this.index];
    this.index += 1;
    if (token === undefined) {
      return Result.fail("the expression ends too early");
    }
    if (token._tag === "Number") {
      return Result.succeed({ _tag: "Constant", value: token.value });
    }
    if (token._tag === "Name") {
      return this.peekSymbol() === "("
        ? this.formula(token.name)
        : Result.succeed({ _tag: "Field", key: token.name });
    }
    if (token.symbol === "-") {
      return Result.map(this.factor(), (operand) => ({
        _tag: "Operation",
        operator: "-",
        left: { _tag: "Constant", value: 0 },
        right: operand,
      }));
    }
    if (token.symbol === "(") {
      return Result.gen(this, function* parenthesized() {
        const inner = yield* this.sum();
        yield* this.expect(")");
        return inner;
      });
    }
    return Result.fail(`"${token.symbol}" cannot start a value`);
  }
}

export const parseExpression = (
  text: string
): Result.Result<Expression, string> => {
  if (text.length > maxExpressionCharacters) {
    return Result.fail(
      `the expression has more than ${maxExpressionCharacters} characters`
    );
  }
  return Result.flatMap(tokensOf(text.toLowerCase()), (tokens) =>
    new ExpressionParser(tokens).parse()
  );
};

export const fieldKeysOf = (expression: Expression): readonly string[] => {
  switch (expression._tag) {
    case "Constant": {
      return [];
    }
    case "Field": {
      return [expression.key];
    }
    case "Operation": {
      return [
        ...fieldKeysOf(expression.left),
        ...fieldKeysOf(expression.right),
      ];
    }
    case "Formula": {
      return [
        ...fieldKeysOf(expression.weight),
        ...fieldKeysOf(expression.reps),
      ];
    }
    default: {
      return expression satisfies never;
    }
  }
};

export const estimatedOneRepMax = (weight: number, reps: number) =>
  reps <= 1 ? weight : weight * (1 + reps / 30);

const applied = (operator: Operator, left: number, right: number) => {
  switch (operator) {
    case "+": {
      return Option.some(left + right);
    }
    case "-": {
      return Option.some(left - right);
    }
    case "*": {
      return Option.some(left * right);
    }
    case "/": {
      return right === 0 ? Option.none() : Option.some(left / right);
    }
    default: {
      return operator satisfies never;
    }
  }
};

export type NumberOfField = (key: string) => Option.Option<number>;

export const evaluate = (
  expression: Expression,
  numberOf: NumberOfField
): Option.Option<number> => {
  switch (expression._tag) {
    case "Constant": {
      return Option.some(expression.value);
    }
    case "Field": {
      return numberOf(expression.key);
    }
    case "Operation": {
      return Option.flatMap(evaluate(expression.left, numberOf), (left) =>
        Option.flatMap(evaluate(expression.right, numberOf), (right) =>
          applied(expression.operator, left, right)
        )
      );
    }
    case "Formula": {
      return Option.flatMap(evaluate(expression.weight, numberOf), (weight) =>
        Option.map(evaluate(expression.reps, numberOf), (reps) =>
          estimatedOneRepMax(weight, reps)
        )
      );
    }
    default: {
      return expression satisfies never;
    }
  }
};
