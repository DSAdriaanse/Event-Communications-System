// The fixed choices of ECS, typed out once. ECS decides things by these words, so an admin cannot edit them (the lists that an admin
// can edit are in pocketbase/pb_hooks/lib/lists.js). The database accepts the same ones: pocketbase/test/choices.test.mjs.

export const REQUEST_STATUSES = ["Pending", "Approved", "En Route", "Fulfilled", "Cancelled"];
export const REQUEST_PRIORITIES = ["Routine", "Urgent", "Emergency"];
/** Radio messages and bulletins. Not the scale of requests. */
export const LOG_PRIORITIES = ["Routine", "Welfare", "Priority", "Emergency"];
export const ASSIGNMENT_STATUSES = ["Scheduled", "Active", "Completed", "Cancelled"];
export const PARTICIPANT_STATUSES = ["Active", "DNS", "DNF", "Completed", "Withdrawn"];
export const EVENT_STATUSES = ["Planning", "Active", "Completed", "Archived"];
export const POSITION_SOURCES = ["None", "Manual", "APRS.fi"];
