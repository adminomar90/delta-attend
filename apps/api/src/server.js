import { NetworkDeviceModel } from './infrastructure/db/models/NetworkDeviceModel.js';
import { startMaintenanceScheduler } from './maintenance/workflow.js';
import bcrypt from 'bcryptjs';
import { app } from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { UserModel } from './infrastructure/db/models/UserModel.js';
import { TaskModel } from './infrastructure/db/models/TaskModel.js';
import { Roles } from './shared/constants.js';
import { startTicketScheduler } from './application/services/ticketScheduler.js';

const ensureSuperAdmin = async () => {
  try {
    const email = 'admin@delta.com';
    const exists = await UserModel.findOne({ email });
    if (exists) return;

    await UserModel.create({
      fullName: 'Super Admin',
      email,
      role: Roles.GENERAL_MANAGER,
      passwordHash: await bcrypt.hash('Admin@123', 10),
      pointsTotal: 0,
      level: 1,
      badges: [],
      team: 'Delta Plus',
      active: true,
    });
    console.log('\u2713 Default super admin created (admin@delta.com / Admin@123)');
  } catch (err) {
    console.warn('\u26a0 Could not seed super admin:', err.message);
  }
};

const start = async () => {
  try {
    try {
      await connectDatabase(env.mongoUri);
      console.log('\u2713 Connected to MongoDB');
      await ensureSuperAdmin();
      await TaskModel.init();
      startTicketScheduler();
      startMaintenanceScheduler();
    } catch (dbError) {
      console.warn('\u26a0 MongoDB connection failed. Running in development mode without database.');
      console.warn('  Install MongoDB or set MONGO_URI environment variable.');
    }

    if (NetworkDeviceModel.db.readyState === 1) await NetworkDeviceModel.backfillShortIds();

    app.listen(env.port, () => {
      console.log(`\u2713 API running on port ${env.port}`);
    });
  } catch (error) {
    console.error('Failed to start API', error);
    process.exit(1);
  }
};

start();
