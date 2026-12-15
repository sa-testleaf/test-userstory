# User Story to Tests

## Jira Cloud integration

The backend fetches Jira issues using Jira Cloud basic authentication. Create an
Atlassian API token for an account that can browse the target project, then copy
`.env.example` to `.env` and set:

- `JIRA_BASE_URL`: your Jira site URL, for example `https://company.atlassian.net`
- `JIRA_EMAIL`: the Atlassian account email associated with the API token
- `JIRA_API_TOKEN`: the API token (keep it in the backend environment; do not
  expose it through frontend variables)

Start the app with `npm run dev`, enter an issue key such as `PROJ-123`, and
select **Fetch Story**. The app fills the story details from Jira, including
acceptance criteria when the issue has a field with that name. Review or edit
the fields, then select **Generate Test Cases**.
