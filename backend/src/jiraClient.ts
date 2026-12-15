interface JiraField {
  id: string
  name: string
}

interface JiraIssue {
  key: string
  fields: Record<string, unknown>
}

export interface JiraStory {
  key: string
  storyTitle: string
  description: string
  acceptanceCriteria: string
  additionalInfo: string
}

export class JiraApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number
  ) {
    super(message)
    this.name = 'JiraApiError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function getText(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim()
  }

  if (Array.isArray(value)) {
    return value.map(getText).filter(Boolean).join('\n')
  }

  if (!isRecord(value)) {
    return ''
  }

  if (typeof value.text === 'string') {
    return value.text
  }

  if (value.type === 'hardBreak') {
    return '\n'
  }

  if (Array.isArray(value.content)) {
    const separator = ['doc', 'bulletList', 'orderedList', 'listItem', 'blockquote'].includes(String(value.type))
      ? '\n'
      : ''
    return value.content
      .map(getText)
      .filter(Boolean)
      .join(separator)
  }

  return ''
}

function formatText(value: unknown): string {
  return getText(value).replace(/\n{3,}/g, '\n\n').trim()
}

function getFieldName(value: unknown): string {
  return isRecord(value) && typeof value.name === 'string' ? value.name : ''
}

export class JiraClient {
  private readonly baseUrl: string
  private readonly authorization: string

  constructor() {
    const baseUrl = process.env.JIRA_BASE_URL?.trim().replace(/\/+$/, '')
    const email = process.env.JIRA_EMAIL?.trim()
    const apiToken = process.env.JIRA_API_TOKEN?.trim()

    if (!baseUrl || !email || !apiToken) {
      throw new JiraApiError(
        'Jira is not configured. Set JIRA_BASE_URL, JIRA_EMAIL, and JIRA_API_TOKEN in the backend environment.',
        503
      )
    }

    this.baseUrl = baseUrl
    this.authorization = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`
  }

  async fetchStory(issueKey: string): Promise<JiraStory> {
    const [issueResponse, fieldsResponse] = await Promise.all([
      this.request(`/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=*all`),
      this.request('/rest/api/3/field')
    ])

    const issueData: unknown = await issueResponse.json()
    const fieldsData: unknown = await fieldsResponse.json()

    if (!isRecord(issueData) || !isRecord(issueData.fields) || typeof issueData.key !== 'string') {
      throw new JiraApiError('Jira returned an invalid issue response.', 502)
    }

    const issue: JiraIssue = {
      key: issueData.key,
      fields: issueData.fields
    }

    if (typeof issue.fields.summary !== 'string' || !issue.fields.summary.trim()) {
      throw new JiraApiError('The Jira issue does not have a summary.', 502)
    }

    const description = formatText(issue.fields.description)
    const acceptanceCriteria = this.getAcceptanceCriteria(issue.fields, fieldsData)
    const status = getFieldName(issue.fields.status)
    const issueType = getFieldName(issue.fields.issuetype)
    const labels = Array.isArray(issue.fields.labels)
      ? issue.fields.labels.filter((label): label is string => typeof label === 'string')
      : []
    const components = Array.isArray(issue.fields.components)
      ? issue.fields.components.map(getFieldName).filter(Boolean)
      : []

    return {
      key: issue.key,
      storyTitle: issue.fields.summary.trim(),
      description,
      acceptanceCriteria: acceptanceCriteria || description,
      additionalInfo: [
        `Jira issue: ${issue.key}`,
        issueType && `Issue type: ${issueType}`,
        status && `Status: ${status}`,
        labels.length > 0 && `Labels: ${labels.join(', ')}`,
        components.length > 0 && `Components: ${components.join(', ')}`
      ].filter((line): line is string => typeof line === 'string').join('\n')
    }
  }

  private getAcceptanceCriteria(
    issueFields: Record<string, unknown>,
    fieldsData: unknown
  ): string {
    if (!Array.isArray(fieldsData)) {
      return ''
    }

    const acceptanceFields = fieldsData.filter((field): field is JiraField =>
      isRecord(field) &&
      typeof field.id === 'string' &&
      typeof field.name === 'string' &&
      /acceptance criteria|acceptance criterion/i.test(field.name)
    )

    return acceptanceFields
      .map(field => formatText(issueFields[field.id]))
      .filter(Boolean)
      .join('\n\n')
  }

  private async request(path: string): Promise<Response> {
    let response: Response
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        headers: {
          Authorization: this.authorization,
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(15000)
      })
    } catch {
      throw new JiraApiError('Could not connect to Jira. Check JIRA_BASE_URL and try again.', 502)
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new JiraApiError(
          'Jira authentication failed or the account cannot access this issue. Check the Jira credentials and permissions.',
          response.status
        )
      }

      if (response.status === 404) {
        throw new JiraApiError('Jira issue or required Jira fields were not found.', 404)
      }

      if (response.status === 429) {
        throw new JiraApiError('Jira rate limit reached. Try again shortly.', 429)
      }

      throw new JiraApiError(`Jira request failed with status ${response.status}.`, 502)
    }

    return response
  }
}
