.PHONY: setup day list render clean

# ─── Setup ────────────────────────────────────────────────────
setup:
	@echo "Setting up the Faceless Documentary Pipeline..."
	python3 -m venv .venv 2>/dev/null || python -m venv .venv
	. .venv/bin/activate && pip install -r requirements.txt
	@cp -n .env.example .env 2>/dev/null || true
	@echo "Setup complete! Edit .env to add your PEXELS_API_KEY."

# ─── List calendar ────────────────────────────────────────────
list:
	@. .venv/bin/activate && python -m pipeline --list

# ─── Render a specific day ────────────────────────────────────
day:
	@. .venv/bin/activate && python -m pipeline --day $(D)

# ─── Render with fallback (Ken Burns only, no Pexels) ────────
fallback:
	@. .venv/bin/activate && python -m pipeline --day $(D) --force-fallback

# ─── Clean output ─────────────────────────────────────────────
clean:
	@rm -rf output/* pipeline/__pycache__ .pytest_cache
	@echo "Output cleaned."

# ─── Help ─────────────────────────────────────────────────────
help:
	@echo ""
	@echo "  FACELESS DOCUMENTARY PIPELINE"
	@echo "  ================================"
	@echo ""
	@echo "  make setup              Install dependencies"
	@echo "  make list               Show 36-day content calendar"
	@echo "  make day D=1            Render Day 1 (Blockbuster)"
	@echo "  make day D=7            Render Day 7 (Circuit City)"
	@echo "  make fallback D=1       Render with Ken Burns fallback"
	@echo "  make clean              Remove output files"
	@echo ""
