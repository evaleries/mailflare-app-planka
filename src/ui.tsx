"use client";

import { definePluginUi } from "@mailflare/plugin-sdk/ui";
import { EmailCards } from "./components/email-cards";

export default definePluginUi({ id: "app-planka", slots: { "message.reader.panel": EmailCards } });
