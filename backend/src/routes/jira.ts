import express from 'express'
import { JiraApiError, JiraClient } from '../jiraClient'

export const jiraRouter = express.Router()

jiraRouter.get('/issues/:issueKey', async (req: express.Request, res: express.Response): Promise<void> => {
  const issueKey = req.params.issueKey.trim().toUpperCase()
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey)) {
    res.status(400).json({ error: 'Enter a valid Jira issue key, such as PROJ-123.' })
    return
  }

  try {
    const story = await new JiraClient().fetchStory(issueKey)
    res.json(story)
  } catch (error) {
    if (error instanceof JiraApiError) {
      res.status(error.statusCode).json({ error: error.message })
      return
    }

    console.error('Error fetching Jira issue:', error)
    res.status(500).json({ error: 'Failed to fetch the Jira issue.' })
  }
})
