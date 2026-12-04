import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyNomodSignature, verifySvixWebhookSignature } from "@/lib/nomod";
import { sendPaymentReceiptEmail, sendOnboardingWelcomeEmail } from "@/lib/email";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    const svixId = req.headers.get("svix-id");
    const svixTimestamp = req.headers.get("svix-timestamp");
    const svixSignature = req.headers.get("svix-signature");
    const legacySignature = req.headers.get("x-nomod-signature");
    const secret = process.env.NOMOD_WEBHOOK_SECRET;

    // Extract transaction properties from either nested (event.data) or flat webhook payload
    const data = body.data || body;
    const eventType = String(body.type || body.event || "").toLowerCase();
    const txId = String(data.id || data.transactionId || data.checkout_id || body.id || "");
    const isSimulation = String(txId).startsWith("SIM-NOMOD-") || body.isSimulation === true || data.isSimulation === true;

    // Enforce Svix (or legacy HMAC) signature check for live non-simulated webhooks when secret is configured
    if (!isSimulation && secret) {
      const svixValid = svixSignature
        ? verifySvixWebhookSignature(rawBody, { svixId, svixTimestamp, svixSignature }, secret)
        : false;
      const legacyValid = legacySignature
        ? verifyNomodSignature(rawBody, legacySignature, secret)
        : false;

      if (!svixValid && !legacyValid) {
        return NextResponse.json(
          { success: false, error: "Invalid webhook signature" },
          { status: 401 }
        );
      }
    }
    const email = (data.customer?.email || data.email || body.email || "").trim().toLowerCase();
    const amount = Number(data.amount || body.amount || 0);
    const status = (data.status || body.status || "").toLowerCase();
    const applicationId =
      data.reference_id ||
      data.metadata?.applicationId ||
      body.reference_id ||
      body.metadata?.applicationId;

    if (!txId) {
      return NextResponse.json(
        { success: false, error: "Missing transaction identifier" },
        { status: 400 }
      );
    }

    // 1. Idempotency Check: Check if transaction has already been recorded and completed
    const existingPayment = await prisma.payment.findUnique({
      where: { transactionRef: txId },
      include: { application: true },
    });

    if (existingPayment && existingPayment.status === "COMPLETED") {
      return NextResponse.json({
        success: true,
        received: true,
        duplicate: true,
        alreadyProcessed: true,
        applicationId: existingPayment.applicationId,
      });
    }

    // Only process successful payments
    const isSuccess =
      status === "paid" ||
      status === "succeeded" ||
      status === "completed" ||
      eventType === "charge.completed" ||
      eventType === "checkout.completed" ||
      eventType === "payment.succeeded";
    if (!isSuccess) {
      return NextResponse.json({
        success: true,
        reconciled: false,
        message: `Ignored status: ${status}`,
      });
    }

    // 2. Locate Application
    let targetApplication = null;

    if (applicationId) {
      targetApplication = await prisma.application.findUnique({
        where: { id: applicationId },
        include: { payments: true, account: true },
      });
    }

    if (!targetApplication && email) {
      const account = await prisma.account.findUnique({
        where: { email },
        include: {
          applications: {
            orderBy: { createdAt: "desc" },
            include: { payments: true, account: true },
          },
        },
      });

      if (account && account.applications.length > 0) {
        // Look for the latest application with a pending payment
        targetApplication =
          account.applications.find((app) =>
            app.payments.some((p) => p.status === "PENDING")
          ) || account.applications[0];
      }
    }

    if (!targetApplication) {
      console.warn(`[Nomod Webhook]: No matching application found for email: ${email}, tx: ${txId}`);
      return NextResponse.json(
        { success: false, error: "Application not found for transaction" },
        { status: 404 }
      );
    }

    // 3. Reconcile Payment in DB
    const pendingPayment = targetApplication.payments.find(
      (p) => p.milestone === "INITIAL_SERVICE_FEE" && p.status === "PENDING"
    );

    await prisma.$transaction(async (tx) => {
      if (pendingPayment) {
        await tx.payment.update({
          where: { id: pendingPayment.id },
          data: {
            status: "COMPLETED",
            transactionRef: txId,
            amountAed: amount > 0 ? amount : pendingPayment.amountAed,
          },
        });
      } else {
        await tx.payment.create({
          data: {
            applicationId: targetApplication.id,
            milestone: "INITIAL_SERVICE_FEE",
            amountAed: amount > 0 ? amount : 999.0,
            status: "COMPLETED",
            transactionRef: txId,
          },
        });
      }

      await tx.application.update({
        where: { id: targetApplication.id },
        data: {
          status: "IN_PROGRESS",
        },
      });

      await tx.auditEvent.create({
        data: {
          applicationId: targetApplication.id,
          actor: "Nomod Webhook",
          action: "INITIAL_SERVICE_FEE_PAID",
          details: {
            transactionId: txId,
            amountAed: amount,
            email,
          },
        },
      });
    }, {
      timeout: 20000,
      maxWait: 15000,
    });

    // 4. Send Payment Confirmation & Onboarding Email (non-blocking)
    const clientEmail = (targetApplication.account?.email || email || "").trim();
    if (clientEmail) {
      const clientName = targetApplication.account?.fullName || "Valued Client";
      const paidAmount = amount > 0 ? amount : (targetApplication.packageType === "COUPLES" ? 1799 : 999);

      sendPaymentReceiptEmail({
        email: clientEmail,
        name: clientName,
        amountAed: paidAmount,
        transactionRef: txId,
        packageType: targetApplication.packageType,
      }).catch((err) => console.error("[Nomod Webhook]: Error dispatching receipt email:", err));

      sendOnboardingWelcomeEmail(clientEmail, clientName)
        .catch((err) => console.error("[Nomod Webhook]: Error dispatching welcome email:", err));
    }

    return NextResponse.json({
      success: true,
      received: true,
      reconciled: true,
      applicationId: targetApplication.id,
    });
  } catch (error: any) {
    console.error("[Nomod Webhook Error]:", error);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
