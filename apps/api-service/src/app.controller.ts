import { BadRequestException, Body, Controller, Get, Inject, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AppService, type IngestPayload } from "./app.service";
import { AuthGuard, Roles } from "./auth.guard";
import { cacheGetOrSet } from "./lib/cache";
import { generateCopilotBriefing } from "./lib/copilot";

@Controller()
export class AppController {
  constructor(@Inject(AppService) private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get("health")
  health() {
    return { status: "ok", service: "api-gateway" };
  }

  @UseGuards(AuthGuard)
  @Get("api/me")
  me(@Req() req: { user: Record<string, unknown> }) {
    return { user: req.user };
  }

  @UseGuards(AuthGuard)
  @Roles("liquidity-manager", "recon-analyst", "settlements-specialist")
  @Post("api/transactions/ingest")
  async ingest(@Body() body: IngestPayload) {
    return this.appService.publishRawIngestion(body);
  }

  @UseGuards(AuthGuard)
  @Roles("liquidity-manager", "risk-controller")
  @Post("api/forecasts/liquidity")
  async forecastLiquidity(@Body() body: Record<string, unknown>) {
    return this.appService.proxyMlWorkers("/predict/liquidity-forecast", body);
  }

  @UseGuards(AuthGuard)
  @Roles("liquidity-manager", "recon-analyst", "settlements-specialist", "risk-controller")
  @Post("api/copilot/briefing")
  async copilotBriefing(
    @Body() body: Record<string, unknown>,
    @Req() req: { user?: { id?: unknown } },
  ) {
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query) {
      throw new BadRequestException("query is required");
    }
    const metricsRaw = body.context_metrics ?? body.contextMetrics;
    const contextMetrics =
      metricsRaw && typeof metricsRaw === "object" && !Array.isArray(metricsRaw)
        ? (metricsRaw as Record<string, unknown>)
        : {};
    const topKRaw = body.top_k ?? body.topK;
    const topK =
      typeof topKRaw === "number"
        ? topKRaw
        : typeof topKRaw === "string"
          ? Number.parseInt(topKRaw, 10)
          : 3;
    const caseIdRaw = body.case_id ?? body.caseId;
    const entityIdRaw = body.entity_id ?? body.entityId;
    const userIdRaw = req.user?.id;
    return generateCopilotBriefing({
      query,
      contextMetrics,
      topK: Number.isFinite(topK) ? topK : 3,
      caseId: typeof caseIdRaw === "string" ? caseIdRaw : null,
      entityId: typeof entityIdRaw === "string" ? entityIdRaw : null,
      userId: typeof userIdRaw === "string" && userIdRaw.length > 0 ? userIdRaw : null,
    });
  }

  @UseGuards(AuthGuard)
  @Roles("liquidity-manager", "recon-analyst", "settlements-specialist", "risk-controller")
  @Get("api/cases")
  async listCases(
    @Query("limit") limitRaw?: string,
    @Query("offset") offsetRaw?: string,
  ) {
    const limit = Math.min(Math.max(Number.parseInt(limitRaw ?? "50", 10) || 50, 1), 100);
    const offset = Math.max(Number.parseInt(offsetRaw ?? "0", 10) || 0, 0);
    return cacheGetOrSet(
      `api:cases:${limit}:${offset}`,
      () => this.appService.listAlertCases(limit, offset),
      30,
    );
  }
}
