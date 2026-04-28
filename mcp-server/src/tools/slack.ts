export const slackToolDefinition = {
  name: "notify_slack",
  description: "Post a message to a Slack channel via Incoming Webhook. No-ops gracefully if SLACK_WEBHOOK_URL is not configured.",
  inputSchema: {
    type: "object" as const,
    properties: {
      message: {
        type: "string",
        description: "The message text to post to Slack",
      },
    },
    required: ["message"],
  },
};

export async function notifySlack(message: string): Promise<string> {
  const webhookUrl = process.env.SLACK_WEBHOOK_URL;
  if (!webhookUrl) {
    return "Slack notification skipped: SLACK_WEBHOOK_URL not configured";
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: message }),
  });

  if (!response.ok) {
    throw new Error(`Slack webhook error: ${response.status}`);
  }

  return "Slack notification sent";
}
