import { Router } from "express";
import adminRoutes from "./adminRoutes.js";
import appointmentsRoutes from "./appointmentsRoutes.js";
import authRoutes from "./authRoutes.js";
import clinicalNotesRoutes from "./clinicalNotesRoutes.js";
import conditionsRoutes from "./conditionsRoutes.js";
import fhirRoutes from "./fhirRoutes.js";
import labReportsRoutes from "./labReportsRoutes.js";
import mlRoutes from "./mlRoutes.js";
import profileRoutes from "./profileRoutes.js";
import readingsRoutes from "./readingsRoutes.js";

const apiRouter = Router();

apiRouter.use(adminRoutes);
apiRouter.use(authRoutes);
apiRouter.use(profileRoutes);
apiRouter.use(fhirRoutes);
apiRouter.use(readingsRoutes);
apiRouter.use(appointmentsRoutes);
apiRouter.use(conditionsRoutes);
apiRouter.use(mlRoutes);
apiRouter.use(clinicalNotesRoutes);
apiRouter.use(labReportsRoutes);

export default apiRouter;
