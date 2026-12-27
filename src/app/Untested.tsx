/** The label on everything not yet tried on a real unit through the page (core/claims.ts), and Help's list of all of it. */
import type { Claim, Claims } from "../core/claims.js";

export const Untested = ({ of, children = "untested" }: { of: Claim | undefined; children?: string }) => (!of || of.unit ? null : <span class="untested" title={of.how}>{children}</span>);
export const ClaimTable = ({ claims }: { claims: Claims }) => (
  <table class="claims"><tbody>
    <tr><th>Part</th><th>On a real unit</th><th>How</th></tr>
    {Object.entries(claims).map(([id, c]) => <tr key={id}><td>{c.part}</td><td>{c.unit ? "yes" : <Untested of={c}>no</Untested>}</td><td>{c.how}</td></tr>)}
  </tbody></table>
);
