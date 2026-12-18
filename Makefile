.PHONY: help deb build frontend backend clean

help:
	@echo "DOEZ Core Banking System (CBS) - Build & Packaging"
	@echo "--------------------------------------------------"
	@echo "  make deb        - Build installable .deb package"
	@echo "  make frontend   - Build frontend assets"
	@echo "  make clean      - Clean build artifacts"

deb:
	python3 packaging/build_deb.py

frontend:
	cd frontend/doez && npm install && npm run build

clean:
	rm -rf build dist frontend/doez/dist
