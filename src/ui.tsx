"use client";

import { definePluginUi } from "@mailflare/plugin-sdk/ui";
import { EmailCards } from "./components/email-cards";

export default definePluginUi({ id: "mailflare-app-planka", slots: { "mail.conversation": EmailCards } });
