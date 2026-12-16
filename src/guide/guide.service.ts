import { BadRequestException, Injectable } from '@nestjs/common';
import { answerFromKnowledge, GuideAnswer } from './guide-answer';

const MAX_QUESTION = 500;

@Injectable()
export class GuideService {
  /** Answers one question from the approved knowledge base. Nothing is stored yet. */
  ask(question: unknown): GuideAnswer {
    const q = typeof question === 'string' ? question.trim() : '';
    if (q.length < 2) throw new BadRequestException('QUESTION_TOO_SHORT');
    if (q.length > MAX_QUESTION) throw new BadRequestException('QUESTION_TOO_LONG');
    return answerFromKnowledge(q);
  }
}
