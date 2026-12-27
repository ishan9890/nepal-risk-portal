from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.brief import BadModelOutput, Language, Role, UnknownUnit, WardBrief, generate_brief
from app.services.embeddings import EmbeddingError
from app.services.llm import LLMError
from app.services.usage import limit_ai_usage
from app.session import get_session

router = APIRouter(prefix="/ai", tags=["ai"])


class BriefRequest(BaseModel):
    unit_code: str = Field(min_length=1, max_length=50)
    role: Role = "resident"
    language: Language = "en"


@router.post("/ward-brief", response_model=WardBrief, dependencies=[Depends(limit_ai_usage)])
async def ward_brief(req: BriefRequest, session: AsyncSession = Depends(get_session)):
    try:
        return await generate_brief(session, req.unit_code, req.role, req.language)
    except UnknownUnit:
        raise HTTPException(404, f"Unknown unit_code: {req.unit_code}")
    except (LLMError, EmbeddingError):
        raise HTTPException(503, "The AI service is temporarily unavailable")
    except BadModelOutput:
        raise HTTPException(502, "The AI returned an invalid response. Please try again.")