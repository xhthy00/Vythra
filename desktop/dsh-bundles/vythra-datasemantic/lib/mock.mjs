import { randomUUID } from 'node:crypto'

// Synthetic math scores. A missing score is an absence, while zero is valid.
const cohorts = {
  north: { label: '北区', scores: [[0, 80, null], [90, 70]] },
  south: { label: '南区', scores: [[60, 90], [100, null]] },
}
const exams = ['期中考试', '期末考试']

export function createMock(dataset) {
  const cohort = cohorts[dataset]
  const choices = exams.map(label => ({ label, ref: randomUUID() }))
  return {
    summary: '模拟数据 · ' + cohort.label + '数学成绩',
    semantic_discover() {
      return {
        measures: ['valid_avg', 'valid_count'],
        definition: '数学均分和有效人数，零分计入，缺考排除。先用 semantic_resolve 确认考试。',
      }
    },
    semantic_resolve({ text }) {
      if (!text.trim()) throw new Error('请输入考试名称')
      return { candidates: choices.filter(item => item.label.includes(text.trim())) }
    },
    semantic_query({ exam_ref }) {
      const index = choices.findIndex(item => item.ref === exam_ref)
      if (index < 0) throw new Error('考试引用无效，请在本会话重新选择')
      const scores = cohort.scores[index].filter(score => score !== null)
      return {
        exam: exams[index],
        valid_avg: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
        valid_count: scores.length,
        truncated: false,
      }
    },
  }
}
