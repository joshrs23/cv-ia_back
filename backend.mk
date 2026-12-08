.DEFAULT_GOAL := help-backend
ROOT_DIR ?= $(abspath $(dir $(lastword $(MAKEFILE_LIST)))/..)
GCP_PROJECT_ID ?= my-cv-ai
REGION ?= us-central1
SERVICE ?= cv-ai-backend
SERVICE_ACCOUNT ?= cv-ia-firestore@$(GCP_PROJECT_ID).iam.gserviceaccount.com

.PHONY: help-backend install-backend dev-backend start-backend check-backend test-backend test-auth-emulator test-history-browser deploy-backend logs-backend docker-build-backend

help-backend:
	@echo "Comandos del backend:"
	@echo "  install-backend       Instalar dependencias con npm install"
	@echo "  dev-backend           Iniciar Node con recarga automatica"
	@echo "  start-backend         Iniciar el servidor"
	@echo "  check-backend         Comprobar sintaxis de los archivos principales"
	@echo "  test-backend          Ejecutar pruebas automatizadas"
	@echo "  test-auth-emulator    Probar autenticacion con emuladores Firebase y Firestore"
	@echo "  test-history-browser  Probar historial con emuladores y navegador"
	@echo "  deploy-backend        Desplegar el backend en Cloud Run"
	@echo "  logs-backend          Consultar logs del servicio"
	@echo "  docker-build-backend  Construir la imagen local"
	@echo "Variables opcionales: GCP_PROJECT_ID, REGION, SERVICE, SERVICE_ACCOUNT"
	@echo "El backend necesita las variables de entorno y credenciales de Firestore."

install-backend:
	cd "$(ROOT_DIR)/back" && npm install

dev-backend:
	cd "$(ROOT_DIR)/back" && node --watch connection.js

start-backend:
	cd "$(ROOT_DIR)/back" && npm start

check-backend:
	cd "$(ROOT_DIR)/back" && node --check connection.js
	cd "$(ROOT_DIR)/back" && node --check controllers/users.js
	cd "$(ROOT_DIR)/back" && node --check controllers/entries.js
	cd "$(ROOT_DIR)/back" && node --check controllers/gpt.js
	cd "$(ROOT_DIR)/back" && node --check middlewares/authenticate.js
	cd "$(ROOT_DIR)/back" && node --check models/firestoreModel.js
	cd "$(ROOT_DIR)/back" && node --check utils/firebaseIdentity.js

test-backend:
	cd "$(ROOT_DIR)/back" && npm test

test-auth-emulator:
	cd "$(ROOT_DIR)/back" && npm run test:emulator

test-history-browser:
	cd "$(ROOT_DIR)/back" && npm run test:history-browser

deploy-backend:
	gcloud run deploy "$(SERVICE)" --source "$(ROOT_DIR)/back" --region "$(REGION)" --project "$(GCP_PROJECT_ID)" --service-account "$(SERVICE_ACCOUNT)"

logs-backend:
	gcloud run services logs read "$(SERVICE)" --region "$(REGION)" --project "$(GCP_PROJECT_ID)"

docker-build-backend:
	cd "$(ROOT_DIR)/back" && docker build -t "$(SERVICE):local" .
