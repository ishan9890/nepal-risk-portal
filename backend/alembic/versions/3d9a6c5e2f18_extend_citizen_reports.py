"""extend citizen reports for public reporting and review

Revision ID: 3d9a6c5e2f18
Revises: 8c2f4d1a7b36
Create Date: 2026-12-27 16:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '3d9a6c5e2f18'
down_revision: Union[str, Sequence[str], None] = '8c2f4d1a7b36'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OLD_STATUS = "status in ('pending','verified','dispatched','resolved')"
NEW_STATUS = "status in ('pending','verified','dispatched','resolved','rejected')"


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('citizen_reports',
                  sa.Column('hazard_type', sa.String(length=50), server_default='other', nullable=False))
    op.add_column('citizen_reports', sa.Column('public_summary', sa.Text(), nullable=True))
    op.add_column('citizen_reports', sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True))
    op.drop_constraint('ck_reports_status', 'citizen_reports', type_='check')
    op.create_check_constraint('ck_reports_status', 'citizen_reports', NEW_STATUS)
    op.create_index(op.f('ix_citizen_reports_created_at'), 'citizen_reports', ['created_at'], unique=False)
    # Unreviewed reports may hold personal details. The API connects as the table's owner,
    # which row level security does not affect; Supabase's own public API gets no access.
    op.execute('ALTER TABLE citizen_reports ENABLE ROW LEVEL SECURITY')


def downgrade() -> None:
    """Downgrade schema. Rejected reports have no place in the old schema and are deleted."""
    op.execute('ALTER TABLE citizen_reports DISABLE ROW LEVEL SECURITY')
    op.drop_index(op.f('ix_citizen_reports_created_at'), table_name='citizen_reports')
    op.execute("DELETE FROM citizen_reports WHERE status = 'rejected'")
    op.drop_constraint('ck_reports_status', 'citizen_reports', type_='check')
    op.create_check_constraint('ck_reports_status', 'citizen_reports', OLD_STATUS)
    op.drop_column('citizen_reports', 'reviewed_at')
    op.drop_column('citizen_reports', 'public_summary')
    op.drop_column('citizen_reports', 'hazard_type')
