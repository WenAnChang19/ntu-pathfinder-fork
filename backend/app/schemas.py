"""Pydantic 請求 / 回應模型。"""
from __future__ import annotations

from pydantic import BaseModel, Field


class SemesterIn(BaseModel):
    label: str = ""
    term: str | None = None  # "上" / "下"
    course_ids: list[str] = Field(default_factory=list)


class PlanCheckIn(BaseModel):
    completed_course_ids: list[str] = Field(default_factory=list)
    semesters: list[SemesterIn] = Field(default_factory=list)
    min_credits: int = 12
    max_credits: int = 25
    workload_limit: int = 18


class SuggestIn(BaseModel):
    path_id: str
    completed_course_ids: list[str] = Field(default_factory=list)
    start_label: str = "大二上"
    start_term: str = "上"
    num_semesters: int = 4
    max_credits: int = 18
    workload_limit: int = 16


class PlanIn(BaseModel):
    owner: str = ""  # 由登入 token 決定，前端送的值會被忽略
    name: str = Field(min_length=1, max_length=128)
    path_id: str | None = None
    completed_course_ids: list[str] = Field(default_factory=list)
    semesters: list[SemesterIn] = Field(default_factory=list)
    settings: dict = Field(default_factory=dict)


class ReviewIn(BaseModel):
    author: str = "匿名"
    rating: int = Field(ge=1, le=5)
    workload: int = Field(ge=1, le=5)
    comment: str = ""
    semester: str = ""
    section_serial: str | None = None  # 修的是哪個流水號（哪位老師），可不填


class SubmissionIn(BaseModel):
    author: str = "匿名"
    title: str = Field(min_length=1, max_length=128)
    goal: str = ""
    description: str = ""
    course_ids: list[str] = Field(default_factory=list)


class CommentIn(BaseModel):
    author: str = "匿名"
    text: str = Field(min_length=1)


class FavoriteIn(BaseModel):
    owner: str = ""  # 由登入 token 決定
    target_type: str
    target_id: str


class AuthIn(BaseModel):
    username: str = Field(min_length=2, max_length=32, pattern=r"^[\w一-鿿-]+$")
    password: str = Field(min_length=4, max_length=128)


class ThreadIn(BaseModel):
    author: str = "匿名"
    tag: str = "討論"
    title: str = Field(min_length=1, max_length=128)
    body: str = Field(default="", max_length=5000)
    section_serial: str | None = None


class ReplyIn(BaseModel):
    author: str = "匿名"
    body: str = Field(min_length=1, max_length=5000)


class LikeIn(BaseModel):
    target_type: str  # review / post / submission
    target_id: str
