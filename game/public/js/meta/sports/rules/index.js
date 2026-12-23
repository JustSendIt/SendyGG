// Send Sports' nine rule books (pure): the server runs every match with them, the browser a practice one.
import * as soccer from "./soccer.js";
import * as hoops from "./hoops.js";
import * as tennis from "./tennis.js";
import * as volley from "./volley.js";
import * as hockey from "./hockey.js";
import * as slugger from "./slugger.js";
import * as bowling from "./bowling.js";
import * as putt from "./putt.js";
import * as football from "./football.js";

export const RULES = { soccer, hoops, tennis, volley, hockey, slugger, bowling, putt, football };
export const SPORT_IDS = Object.keys(RULES);
