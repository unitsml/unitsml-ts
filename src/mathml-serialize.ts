// MathML string rendering through the plurimath mml model stack
// (github.com/plurimath/mml-ts — the TypeScript port of plurimath/mml, the
// MathML library unitsml-ruby builds its documents with). The Formula
// node tree is the model; this module converts it to the generated mml v4
// classes and serializes with stringifyMath4. No MathML text is ever
// assembled by hand here.
//
// The XML engines initialize per runtime through src/xml-runtime.ts: Node
// and the browser on their own, Cloudflare Workers through the modules
// unitsml/edge binds (or configureMathml).
import { stringifyMath4, v4, type MathML4 } from "@plurimath/mml";
import { htmlEntityToUnicode, type MathmlNode } from "./mathml.js";
import type { Formula, FormulaOptions } from "./model.js";
import { toArray } from "./model.js";
import { mathmlReady } from "./xml-runtime.js";

type MmlElementClass =
  | typeof v4.MmlV4Math_mml_v4
  | typeof v4.MmlV4Mi_mml_v4
  | typeof v4.MmlV4Mo_mml_v4
  | typeof v4.MmlV4Mn_mml_v4
  | typeof v4.MmlV4Mrow_mml_v4
  | typeof v4.MmlV4Msup_mml_v4
  | typeof v4.MmlV4Msub_mml_v4
  | typeof v4.MmlV4Msqrt_mml_v4
  | typeof v4.MmlV4Mfrac_mml_v4
  | typeof v4.MmlV4Mtext_mml_v4
  | typeof v4.MmlV4Mspace_mml_v4;

const MML_CLASSES: Record<string, MmlElementClass> = {
  math: v4.MmlV4Math_mml_v4,
  mi: v4.MmlV4Mi_mml_v4,
  mo: v4.MmlV4Mo_mml_v4,
  mn: v4.MmlV4Mn_mml_v4,
  mrow: v4.MmlV4Mrow_mml_v4,
  msup: v4.MmlV4Msup_mml_v4,
  msub: v4.MmlV4Msub_mml_v4,
  msqrt: v4.MmlV4Msqrt_mml_v4,
  mfrac: v4.MmlV4Mfrac_mml_v4,
  mtext: v4.MmlV4Mtext_mml_v4,
  mspace: v4.MmlV4Mspace_mml_v4,
};

/** Converts the unitsml MathML node tree to the generated mml v4 model.
 * Attributes land on their declared members when the class has one, and in
 * `other_attributes` otherwise; children keep document order through
 * `__lml_content` element tokens. */
export function mathmlModel(input: MathmlNode | MathmlNode[]): MathML4 {
  const node = Array.isArray(input)
    ? { method: "math" as const, attrs: { display: "block" }, children: input }
    : withDisplay(input);
  return buildModel(node) as MathML4;
}

/** The unitsml-ruby `Formula#to_mathml` string: the root `<math>` document
 * the mml stack writes for the formula's node tree. Resolves once the XML
 * engines can serialize. */
export async function toMathmlString(
  formula: Formula,
  options: FormulaOptions = {},
): Promise<string> {
  await mathmlReady();
  return stringifyMath4(mathmlModel(formula.toMathml(options)));
}

type MathmlTree = MathmlNode & { attrs?: Record<string, string>; children?: MathmlNode[] };

function withDisplay(node: MathmlNode): MathmlTree {
  if (node.method !== "math") {
    return { method: "math", attrs: { display: "block" }, children: toArray(node as MathmlNode) };
  }
  return { ...node, attrs: { display: "block", ...(node.attrs ?? {}) } };
}

function buildModel(node: MathmlTree): unknown {
  const klass = MML_CLASSES[node.method];
  if (klass === undefined) {
    throw new Error(`unitsml/mathml: no generated mml v4 class for <${node.method}>`);
  }
  const init: Record<string, unknown> = {};
  const otherAttributes: Record<string, string> = {};
  const members: readonly string[] = klass.memberNames;
  for (const [name, value] of Object.entries(node.attrs ?? {})) {
    if (members.includes(name)) init[name] = value;
    else otherAttributes[name] = value;
  }
  if (Object.keys(otherAttributes).length > 0) init.other_attributes = otherAttributes;
  if (node.value !== undefined) init.value = [htmlEntityToUnicode(node.value)];
  const childLists: Record<string, unknown[]> = {};
  const content: { kind: "element"; attribute: string; index: number }[] = [];
  for (const child of node.children ?? []) {
    const attribute = `${child.method}_value`;
    (childLists[attribute] ??= []).push(buildModel(child as MathmlTree));
    content.push({ kind: "element", attribute, index: childLists[attribute].length - 1 });
  }
  for (const [attribute, list] of Object.entries(childLists)) {
    if (!members.includes(attribute)) {
      throw new Error(`unitsml/mathml: <${node.method}> has no ${attribute} member`);
    }
    init[attribute] = list;
  }
  if (content.length > 0) init.__lml_content = content;
  return new (klass as new (init: Record<string, unknown>) => unknown)(init);
}
