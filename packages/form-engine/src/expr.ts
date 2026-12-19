type CmpOp = '>' | '<' | '>=' | '<=' | '==' | '!=';

export type Ast =
  | { type: 'num'; value: number }
  | { type: 'bool'; value: boolean }
  | { type: 'ident'; name: string }
  | { type: 'phase' }
  | { type: 'view' }
  | { type: 'abs'; value: Ast }
  | { type: 'velocity'; name: string }
  | { type: 'rep_min'; name: string }
  | { type: 'rep_max'; name: string }
  | { type: 'not'; value: Ast }
  | { type: 'logic'; op: 'and' | 'or'; left: Ast; right: Ast }
  | { type: 'cmp'; op: CmpOp; left: Ast; right: Ast }
  | { type: 'in'; value: Ast; options: string[] };

export interface ExprContext {
  phase: string | null;
  view: string;
  features: Record<string, number>;
  velocities: Record<string, number>;
  repMin: Record<string, number>;
  repMax: Record<string, number>;
}

type Token =
  | { k: 'num'; v: number }
  | { k: 'id'; v: string }
  | { k: 'op'; v: CmpOp }
  | { k: 'sym'; v: string };

const CMP = new Set(['>', '<', '>=', '<=', '==', '!=']);

export function parseExpr(source: string): Ast {
  const parser = new Parser(tokenize(source), source);
  const ast = parser.parseOr();
  parser.end();
  return ast;
}

export function evalExpr(ast: Ast, ctx: ExprContext): number | boolean | string {
  switch (ast.type) {
    case 'num':
      return ast.value;
    case 'bool':
      return ast.value;
    case 'phase':
      return ctx.phase ?? '';
    case 'view':
      return ctx.view;
    case 'ident':
      if (Object.prototype.hasOwnProperty.call(ctx.features, ast.name)) {
        const value = ctx.features[ast.name];
        return typeof value === 'number' ? value : Number.NaN;
      }
      return ast.name;
    case 'abs': {
      const inner = evalExpr(ast.value, ctx);
      return typeof inner === 'number' ? Math.abs(inner) : Number.NaN;
    }
    case 'velocity':
      return ctx.velocities[ast.name] ?? Number.NaN;
    case 'rep_min': {
      const held = ctx.repMin[ast.name];
      if (typeof held === 'number' && Number.isFinite(held)) return held;
      return ctx.features[ast.name] ?? Number.NaN;
    }
    case 'rep_max': {
      const held = ctx.repMax[ast.name];
      if (typeof held === 'number' && Number.isFinite(held)) return held;
      return ctx.features[ast.name] ?? Number.NaN;
    }
    case 'not':
      return !isTrue(evalExpr(ast.value, ctx));
    case 'logic':
      return ast.op === 'and'
        ? isTrue(evalExpr(ast.left, ctx)) && isTrue(evalExpr(ast.right, ctx))
        : isTrue(evalExpr(ast.left, ctx)) || isTrue(evalExpr(ast.right, ctx));
    case 'cmp':
      return compare(evalExpr(ast.left, ctx), ast.op, evalExpr(ast.right, ctx));
    case 'in': {
      const value = String(evalExpr(ast.value, ctx));
      return ast.options.includes(value);
    }
    default:
      return false;
  }
}

export function isTrue(value: number | boolean | string): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
  return value.length > 0;
}

const VIEWS = new Set(['front', 'side', 'front45', 'unknown']);

export function validateExpr(
  ast: Ast,
  features: Set<string>,
  phases: Set<string>,
  label: string,
): void {
  const numeric = (node: Ast) => {
    if (node.type === 'num' || node.type === 'abs' || node.type === 'velocity' || node.type === 'rep_min' || node.type === 'rep_max') {
      return;
    }
    if (node.type === 'ident' && features.has(node.name)) return;
    throw new Error(`${label}: expected a number in "${node.type}"`);
  };

  const walk = (node: Ast) => {
    switch (node.type) {
      case 'num':
      case 'bool':
      case 'phase':
      case 'view':
        return;
      case 'ident':
        if (!features.has(node.name)) {
          throw new Error(`${label}: unknown feature "${node.name}"`);
        }
        return;
      case 'abs':
        numeric(node.value);
        walk(node.value);
        return;
      case 'velocity':
      case 'rep_min':
      case 'rep_max':
        if (!features.has(node.name)) throw new Error(`${label}: unknown feature "${node.name}"`);
        return;
      case 'not':
        walk(node.value);
        return;
      case 'logic':
        walk(node.left);
        walk(node.right);
        return;
      case 'in':
        if (node.value.type === 'phase') {
          for (const option of node.options) {
            if (!phases.has(option)) throw new Error(`${label}: unknown phase "${option}"`);
          }
          return;
        }
        if (node.value.type === 'view') {
          for (const option of node.options) {
            if (!VIEWS.has(option)) throw new Error(`${label}: unknown view "${option}"`);
          }
          return;
        }
        throw new Error(`${label}: "in" only works with phase or view`);
      case 'cmp':
        if (node.op === '==' || node.op === '!=') {
          checkEquality(node.left, node.right);
          checkEquality(node.right, node.left);
          if (node.left.type !== 'phase' && node.left.type !== 'view' && node.right.type !== 'phase' && node.right.type !== 'view') {
            walk(node.left);
            walk(node.right);
          }
          return;
        }
        numeric(node.left);
        numeric(node.right);
        walk(node.left);
        walk(node.right);
        return;
      default:
        return;
    }
  };

  const checkEquality = (special: Ast, other: Ast) => {
    if (special.type === 'phase') {
      if (other.type !== 'ident' || !phases.has(other.name)) {
        throw new Error(`${label}: phase compared with something that is not a phase`);
      }
    }
    if (special.type === 'view') {
      if (other.type !== 'ident' || !VIEWS.has(other.name)) {
        throw new Error(`${label}: view compared with something that is not a view`);
      }
    }
  };

  walk(ast);
}

function compare(left: number | boolean | string, op: CmpOp, right: number | boolean | string): boolean {
  if (typeof left === 'number' && typeof right === 'number') {
    if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
    switch (op) {
      case '>':
        return left > right;
      case '<':
        return left < right;
      case '>=':
        return left >= right;
      case '<=':
        return left <= right;
      case '==':
        return left === right;
      case '!=':
        return left !== right;
      default:
        return false;
    }
  }
  if (op === '==') return left === right;
  if (op === '!=') return left !== right;
  return false;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const fail = (msg: string): never => {
    throw new Error(`Bad expression "${source}": ${msg}`);
  };
  while (i < source.length) {
    const c = source[i]!;
    if (c === ' ' || c === '\t' || c === '\n') {
      i += 1;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (two === '>=' || two === '<=' || two === '==' || two === '!=') {
      tokens.push({ k: 'op', v: two as CmpOp });
      i += 2;
      continue;
    }
    if (c === '>' || c === '<') {
      tokens.push({ k: 'op', v: c as CmpOp });
      i += 1;
      continue;
    }
    if ('()[],'.includes(c)) {
      tokens.push({ k: 'sym', v: c });
      i += 1;
      continue;
    }
    if (c === '-') {
      const match = /^-(\d+(?:\.\d+)?)/.exec(source.slice(i));
      if (!match) throw new Error(`Bad expression "${source}": expected a number after "-"`);
      tokens.push({ k: 'num', v: -Number(match[1] ?? '0') });
      i += match[0].length;
      continue;
    }
    if (c >= '0' && c <= '9') {
      const match = /^(\d+(?:\.\d+)?)/.exec(source.slice(i));
      if (!match) throw new Error(`Bad expression "${source}": bad number`);
      tokens.push({ k: 'num', v: Number(match[1] ?? '0') });
      i += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
      if (!match) throw new Error(`Bad expression "${source}": bad name`);
      tokens.push({ k: 'id', v: match[0] });
      i += match[0].length;
      continue;
    }
    fail(`unexpected "${c}"`);
  }
  return tokens;
}

class Parser {
  private index = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly source: string,
  ) {}

  parseOr(): Ast {
    let left = this.parseAnd();
    while (this.eatId('or')) {
      left = { type: 'logic', op: 'or', left, right: this.parseAnd() };
    }
    return left;
  }

  end(): void {
    if (this.index < this.tokens.length) {
      throw new Error(`Bad expression "${this.source}": unexpected token`);
    }
  }

  private parseAnd(): Ast {
    let left = this.parseNot();
    while (this.eatId('and')) {
      left = { type: 'logic', op: 'and', left, right: this.parseNot() };
    }
    return left;
  }

  private parseNot(): Ast {
    if (this.eatId('not')) return { type: 'not', value: this.parseNot() };
    return this.parseCmp();
  }

  private parseCmp(): Ast {
    const left = this.parsePrimary();
    if (this.peekId('in')) {
      this.index += 1;
      this.expectSym('[');
      const options = [this.expectId()];
      while (this.eatSym(',')) options.push(this.expectId());
      this.expectSym(']');
      return { type: 'in', value: left, options };
    }
    const op = this.peek();
    if (op?.k === 'op' && CMP.has(op.v)) {
      this.index += 1;
      const right = this.parsePrimary();
      return { type: 'cmp', op: op.v, left, right };
    }
    return left;
  }

  private parsePrimary(): Ast {
    const token = this.pop();
    if (!token) this.fail('unexpected end');
    if (token.k === 'num') return { type: 'num', value: token.v };
    if (token.k === 'sym' && token.v === '(') {
      const inner = this.parseOr();
      this.expectSym(')');
      return inner;
    }
    if (token.k === 'id') {
      if (token.v === 'true') return { type: 'bool', value: true };
      if (token.v === 'false') return { type: 'bool', value: false };
      if (token.v === 'phase') return { type: 'phase' };
      if (token.v === 'view') return { type: 'view' };
      if (token.v === 'abs' || token.v === 'velocity' || token.v === 'rep_min' || token.v === 'rep_max') {
        this.expectSym('(');
        const nameOrInner = token.v === 'abs' ? this.parseOr() : null;
        const name = nameOrInner ? '' : this.expectId();
        this.expectSym(')');
        if (token.v === 'abs') return { type: 'abs', value: nameOrInner! };
        if (token.v === 'velocity') return { type: 'velocity', name };
        if (token.v === 'rep_min') return { type: 'rep_min', name };
        return { type: 'rep_max', name };
      }
      return { type: 'ident', name: token.v };
    }
    this.fail('unexpected token');
  }

  private peek(): Token | undefined {
    return this.tokens[this.index];
  }

  private pop(): Token | undefined {
    const token = this.tokens[this.index];
    this.index += 1;
    return token;
  }

  private eatId(value: string): boolean {
    const token = this.peek();
    if (token?.k === 'id' && token.v === value) {
      this.index += 1;
      return true;
    }
    return false;
  }

  private peekId(value: string): boolean {
    const token = this.peek();
    return token?.k === 'id' && token.v === value;
  }

  private eatSym(value: string): boolean {
    const token = this.peek();
    if (token?.k === 'sym' && token.v === value) {
      this.index += 1;
      return true;
    }
    return false;
  }

  private expectSym(value: string): void {
    if (!this.eatSym(value)) this.fail(`expected "${value}"`);
  }

  private expectId(): string {
    const token = this.pop();
    if (token?.k !== 'id') this.fail('expected a name');
    return token.v;
  }

  private fail(message: string): never {
    throw new Error(`Bad expression "${this.source}": ${message}`);
  }
}
