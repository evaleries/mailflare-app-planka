"use client";

import board from "./pages/board";
import layout from "./pages/layout";
import newCard from "./pages/new-card";
import settings from "./pages/settings";

/** Screens by address; `settings` is the app's screen under Admin → Updates. */
const pages = {
	planka: board,
	"planka/new": newCard,
	"planka/[board]": board,
	layout,
	settings,
};
export default pages;
