"""study artifact cache

Revision ID: 9c4f1e8a2b10
Revises: 74eb271ec556
Create Date: 2026-12-14 10:30:00.000000

Adds persistent study_artifact_caches table for Concept Map (Visualize)
and Learn Mode outlines/topics across single and multi-document sets.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '9c4f1e8a2b10'
down_revision: Union[str, None] = '74eb271ec556'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'study_artifact_caches',
        sa.Column('id', sa.String(), nullable=False),
        sa.Column('owner_type', sa.String(), nullable=False),
        sa.Column('owner_id', sa.String(), nullable=False),
        sa.Column('artifact_type', sa.String(), nullable=False),
        sa.Column('cache_key', sa.String(), nullable=False),
        sa.Column('document_ids', sa.JSON(), nullable=False),
        sa.Column('payload', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint(
            'owner_type',
            'owner_id',
            'artifact_type',
            'cache_key',
            name='uq_study_artifact_cache_owner_type_key',
        ),
    )
    with op.batch_alter_table('study_artifact_caches', schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f('ix_study_artifact_caches_owner_id'),
            ['owner_id'],
            unique=False,
        )
        batch_op.create_index(
            'ix_study_artifact_caches_owner_type_key',
            ['owner_type', 'owner_id', 'artifact_type', 'cache_key'],
            unique=False,
        )


def downgrade() -> None:
    with op.batch_alter_table('study_artifact_caches', schema=None) as batch_op:
        batch_op.drop_index('ix_study_artifact_caches_owner_type_key')
        batch_op.drop_index(batch_op.f('ix_study_artifact_caches_owner_id'))

    op.drop_table('study_artifact_caches')
