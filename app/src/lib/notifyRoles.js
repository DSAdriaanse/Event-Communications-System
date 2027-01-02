// Who holds a role, as the server counts it for the notification lists (rolesOf in lib/alerts.js).

export const holds = (op, role, assignments) => {
  const call = String(op.callsign || "").trim().toUpperCase();
  return op.role === role || assignments.some((a) => a.role === role && call && String(a.operator_callsign || "").trim().toUpperCase() === call && !["Cancelled", "Completed"].includes(a.status));
};

/** Whether a list reaches this operator by e-mail. rule: { roles, who }. */
export const mailedBy = (rule, op, assignments) => !!rule?.who?.[op.id]?.includes("e") || Object.entries(rule?.roles || {}).some(([role, how]) => how.includes("e") && holds(op, role, assignments));
