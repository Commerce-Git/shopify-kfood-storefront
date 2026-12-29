import * as React from "react";
import { Section, Text } from "react-email";
import { EMAIL_TEMPLATES, TEMPLATE_STATUS, type EmailPipelineId } from "../../pipeline-config";

export function DevInspectorRibbon({ emailId }: { emailId: EmailPipelineId }) {
  if (process.env.NODE_ENV === "production") return null;

  const { title, state, entries } = EMAIL_TEMPLATES[emailId];
  const { label, color, background } = TEMPLATE_STATUS[state];
  return (
    <Section style={{ background, color, borderRadius: 8, padding: "10px 14px", marginBottom: 20 }}>
      <Text style={{ fontSize: 12, margin: 0 }}><strong>DEV PREVIEW · {title}</strong> · {label}</Text>
      <Text style={{ fontSize: 11, margin: 0, overflowWrap: "anywhere" }}>{entries.join(" · ")}</Text>
    </Section>
  );
}
